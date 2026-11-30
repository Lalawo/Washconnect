import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  getListLoyaltyProgramsQueryKey,
  getListLoyaltyProgramHistoryQueryKey,
  getListMembershipBenefitsQueryKey,
  getListPackageVouchersQueryKey,
  getListServicePackagesQueryKey,
  useCreateLoyaltyProgram,
  useCreateMembershipBenefit,
  useCreatePackageVoucher,
  useCreateServicePackage,
  useListBranches,
  useListLoyaltyPrograms,
  useListLoyaltyProgramHistory,
  useListMembershipBenefits,
  useListPackageVouchers,
  useListServicePackages,
  useUpdateLoyaltyProgram,
  useUpdateMembershipBenefit,
  useUpdatePackageVoucher,
  useUpdateServicePackage,
  useApproveLoyaltyProgram,
  usePublishLoyaltyProgram,
  useSubmitLoyaltyProgram,
  useSuspendLoyaltyProgram,
  type LoyaltyProgram,
  type LoyaltyProgramInput,
  type MembershipBenefitInput,
  type PackageVoucher,
  type PackageVoucherInput,
  type ServicePackage,
  type ServicePackageInput,
} from "@workspace/api-client-react";
import {
  ActionButton,
  Feedback,
  FormField,
  Module,
  PageHeading,
  Panel,
  QueryState,
  StatusTag,
  SubmitLabel,
  textInputClass,
} from "@/components/portal/PortalPrimitives";
import { formatDate } from "@/components/portal/PortalPrimitives";
import { Check, Edit3, Plus, X, History, Send, BadgeCheck, Rocket, Pause, Search } from "lucide-react";
import { Link } from "wouter";

type Tab = "programs" | "packages" | "vouchers" | "benefits";
const tabs: { id: Tab; label: string; hint: string }[] = [
  { id: "programs", label: "Chương trình", hint: "Thời gian, trạng thái và điều kiện tổng quát." },
  { id: "packages", label: "Gói dịch vụ", hint: "Giá, số lượt, loại xe, hình thức rửa và phạm vi cơ sở." },
  { id: "vouchers", label: "Voucher", hint: "Giới hạn số lần đổi và thời hạn mã." },
  { id: "benefits", label: "Quyền lợi hội viên", hint: "Quyền lợi thực tế theo hạng thành viên." },
];

const vehicles: ServicePackageInput["coveredVehicleTypes"] = ["motorcycle", "car", "commercial"];
const modes: ServicePackageInput["coveredModes"] = ["manual", "self", "automatic"];
const vehicleLabels: Record<string, string> = { motorcycle: "Xe máy", car: "Ô tô", commercial: "Xe thương mại" };
const modeLabels: Record<string, string> = { manual: "Thủ công", self: "Tự phục vụ", automatic: "Tự động" };
const tiers = ["bronze", "silver", "gold", "platinum"] as const;

const emptyProgram = (): LoyaltyProgramInput => ({
  programCode: "",
  programName: "",
  description: "",
  programType: "loyalty",
  startsAt: null,
  endsAt: null,
  targetAudience: ["individual"],
  coveredVehicleTypes: ["car"],
  serviceCodes: [],
  partnerIds: [],
  branchIds: [],
  salesChannels: ["admin"],
  conditions: {},
});
const emptyPackage = (): ServicePackageInput => ({
  programId: null,
  packageCode: "",
  packageName: "",
  description: "",
  commerceType: "wash_uses",
  price: 0,
  includedUses: 5,
  validDays: 30,
  coveredVehicleTypes: ["car"],
  coveredModes: ["manual"],
  branchIds: [],
  targetAudience: ["individual"],
  salesChannels: ["admin"],
  benefits: [{ benefitCode: "WASH", benefitName: "Lượt rửa", benefitType: "wash_uses", quantity: 5, serviceCode: null, value: null }],
  status: "draft",
});
const emptyVoucher = (): PackageVoucherInput => ({
  code: "",
  packageId: 0,
  maxRedemptions: 100,
  startsAt: null,
  expiresAt: null,
  status: "active",
});
const emptyBenefit = (): MembershipBenefitInput => ({
  tier: "bronze",
  benefitCode: "",
  benefitName: "",
  description: "",
  benefitType: "text",
  value: null,
  status: "active",
});

function localDateTime(value?: string | null) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}
function toIso(value?: string | null) {
  return value ? new Date(value).toISOString() : null;
}
function money(value: number) {
  return `${new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 }).format(value)} ₫`;
}
function messageFrom(error: unknown) {
  return error instanceof Error ? error.message.replace(/^HTTP \d+ [^:]+:\s*/, "") : "Không thể lưu dữ liệu.";
}

export function PackagesPage({ initialTab = "programs" }: { initialTab?: Tab } = {}) {
  const cache = useQueryClient();
  const [tab, setTab] = useState<Tab>(initialTab);
  const [programId, setProgramId] = useState<number | null>(null);
  const [packageId, setPackageId] = useState<number | null>(null);
  const [voucherId, setVoucherId] = useState<number | null>(null);
  const [benefitId, setBenefitId] = useState<number | null>(null);
  const [packageSearch, setPackageSearch] = useState("");
  const [packageStatusFilter, setPackageStatusFilter] = useState("all");
  const [programDraft, setProgramDraft] = useState<LoyaltyProgramInput>(emptyProgram);
  const [packageDraft, setPackageDraft] = useState<ServicePackageInput>(emptyPackage);
  const [voucherDraft, setVoucherDraft] = useState<PackageVoucherInput>(emptyVoucher);
  const [benefitDraft, setBenefitDraft] = useState<MembershipBenefitInput>(emptyBenefit);
  const [programConditionsText, setProgramConditionsText] = useState("{}");
  const [programServiceCodesText, setProgramServiceCodesText] = useState("");
  const [programPartnerIdsText, setProgramPartnerIdsText] = useState("");
  const [programBranchIdsText, setProgramBranchIdsText] = useState("");
  const [historyProgramId, setHistoryProgramId] = useState<number | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const programsQuery = useListLoyaltyPrograms({ query: { queryKey: getListLoyaltyProgramsQueryKey() } });
  const packagesQuery = useListServicePackages(undefined, { query: { queryKey: getListServicePackagesQueryKey() } });
  const vouchersQuery = useListPackageVouchers({ query: { queryKey: getListPackageVouchersQueryKey() } });
  const benefitsQuery = useListMembershipBenefits({ query: { queryKey: getListMembershipBenefitsQueryKey() } });
  const branchesQuery = useListBranches();
  const programHistoryQuery = useListLoyaltyProgramHistory(historyProgramId ?? 0, {
    query: {
      enabled: historyProgramId !== null,
      queryKey: getListLoyaltyProgramHistoryQueryKey(historyProgramId ?? 0),
    },
  });
  const createProgram = useCreateLoyaltyProgram();
  const updateProgram = useUpdateLoyaltyProgram();
  const createPackage = useCreateServicePackage();
  const updatePackage = useUpdateServicePackage();
  const createVoucher = useCreatePackageVoucher();
  const updateVoucher = useUpdatePackageVoucher();
  const createBenefit = useCreateMembershipBenefit();
  const updateBenefit = useUpdateMembershipBenefit();
  const submitProgramAction = useSubmitLoyaltyProgram();
  const approveProgramAction = useApproveLoyaltyProgram();
  const publishProgramAction = usePublishLoyaltyProgram();
  const suspendProgramAction = useSuspendLoyaltyProgram();
  const allPackages = packagesQuery.data ?? [];
  const visiblePackages = allPackages.filter((item) => {
    const search = packageSearch.trim().toLocaleLowerCase("vi");
    return (!search || `${item.packageCode} ${item.packageName} ${item.description}`.toLocaleLowerCase("vi").includes(search)) &&
      (packageStatusFilter === "all" || item.status === packageStatusFilter);
  });
  const selectedPackageProgram = (programsQuery.data ?? []).find((program) => program.id === packageDraft.programId);
  const packageCanBeActive = !packageDraft.programId || selectedPackageProgram?.status === "active";
  const packageBenefitPreview = packageDraft.commerceType === "wash_uses"
    ? [{ benefitName: "Lượt rửa", quantity: packageDraft.includedUses }]
    : packageDraft.benefits;
  const packageStatusOptions = packageId
    ? packageDraft.status === "draft"
      ? [{ value: "draft", label: "Nháp" }, ...(packageCanBeActive ? [{ value: "active", label: "Đang bán" }] : []), { value: "archived", label: "Lưu trữ" }]
      : packageDraft.status === "active"
        ? [{ value: "active", label: "Đang bán" }, { value: "suspended", label: "Tạm dừng" }, { value: "archived", label: "Lưu trữ" }]
        : packageDraft.status === "suspended"
          ? [{ value: "suspended", label: "Tạm dừng" }, ...(packageCanBeActive ? [{ value: "active", label: "Đang bán" }] : []), { value: "archived", label: "Lưu trữ" }]
          : [{ value: "archived", label: "Lưu trữ" }]
    : [{ value: "draft", label: "Nháp" }, ...(packageCanBeActive ? [{ value: "active", label: "Đang bán" }] : [])];
  const packageFieldsLocked = Boolean(packageId && packageDraft.status !== "draft");

  const clearNotice = () => { setNotice(""); setError(""); };
  const invalidate = async (key: readonly unknown[]) => cache.invalidateQueries({ queryKey: key });
  const saving =
    createProgram.isPending || updateProgram.isPending ||
    createPackage.isPending || updatePackage.isPending ||
    createVoucher.isPending || updateVoucher.isPending ||
    createBenefit.isPending || updateBenefit.isPending ||
    submitProgramAction.isPending || approveProgramAction.isPending ||
    publishProgramAction.isPending || suspendProgramAction.isPending;

  const submitProgram = async (event: FormEvent) => {
    event.preventDefault();
    clearNotice();
    try {
      let conditions: Record<string, unknown>;
      try {
        const parsedConditions: unknown = JSON.parse(programConditionsText || "{}");
        if (!parsedConditions || typeof parsedConditions !== "object" || Array.isArray(parsedConditions)) {
          throw new Error("Điều kiện phải là một đối tượng JSON.");
        }
        conditions = parsedConditions as Record<string, unknown>;
      } catch {
        throw new Error("Điều kiện phải là JSON hợp lệ dạng { ... }.");
      }
      const payload = {
        ...programDraft,
        startsAt: toIso(programDraft.startsAt),
        endsAt: toIso(programDraft.endsAt),
        serviceCodes: programServiceCodesText.split(",").map((item) => item.trim()).filter(Boolean),
        partnerIds: programPartnerIdsText.split(",").map((item) => item.trim()).filter(Boolean),
        branchIds: programBranchIdsText.split(",").map((item) => Number(item.trim())).filter((item) => Number.isInteger(item) && item > 0),
        conditions,
      };
      if (programDraft.startsAt && programDraft.endsAt && new Date(programDraft.startsAt) >= new Date(programDraft.endsAt)) {
        throw new Error("Ngày kết thúc chương trình phải sau ngày bắt đầu.");
      }
      if (programId) await updateProgram.mutateAsync({ id: programId, data: payload });
      else await createProgram.mutateAsync({ data: payload });
      await invalidate(getListLoyaltyProgramsQueryKey());
      setProgramDraft(emptyProgram());
      setProgramId(null);
      setProgramConditionsText("{}");
      setProgramServiceCodesText("");
      setProgramPartnerIdsText("");
      setProgramBranchIdsText("");
      setNotice(programId ? "Đã cập nhật chương trình." : "Đã tạo chương trình.");
    } catch (caught) { setError(messageFrom(caught)); }
  };

  const submitPackage = async (event: FormEvent) => {
    event.preventDefault();
    clearNotice();
    if (!packageDraft.coveredVehicleTypes.length || !packageDraft.coveredModes.length) {
      setError("Chọn ít nhất một loại xe và một hình thức rửa.");
      return;
    }
    if (packageDraft.targetAudience.length === 0 || packageDraft.salesChannels.length === 0) {
      setError("Chọn ít nhất một nhóm khách hàng và một kênh bán.");
      return;
    }
    if (packageDraft.validDays !== null && packageDraft.validDays !== undefined && packageDraft.validDays < 1) {
      setError("Thời hạn phải từ 1 ngày trở lên; để trống nếu không hết hạn.");
      return;
    }
    if (packageDraft.status === "active" && !packageCanBeActive) {
      setError("Gói chỉ được mở bán khi chương trình liên kết đã công bố và đang hiệu lực.");
      return;
    }
    try {
      const benefits: ServicePackageInput["benefits"] = packageDraft.commerceType === "wash_uses"
        ? [{
            benefitCode: "WASH",
            benefitName: "Lượt rửa",
            benefitType: "wash_uses",
            quantity: packageDraft.includedUses,
            serviceCode: null,
            value: null,
          }]
        : packageDraft.benefits;
      if (packageDraft.status === "active" && packageDraft.commerceType !== "wash_uses" && !benefits.length) {
        throw new Error("Hãy thêm dịch vụ hoặc add-on tại mục Cấu phần trước khi mở bán gói.");
      }
      const payload = { ...packageDraft, benefits };
      const existingPackage = allPackages.find((item) => item.id === packageId);
      if (existingPackage && existingPackage.status !== packageDraft.status &&
        ["suspended", "archived"].includes(packageDraft.status) &&
        !window.confirm(`Xác nhận chuyển gói sang trạng thái ${packageDraft.status === "suspended" ? "tạm dừng" : "lưu trữ"}?`)) {
        return;
      }
      if (packageId) await updatePackage.mutateAsync({ id: packageId, data: payload });
      else await createPackage.mutateAsync({ data: payload });
      await invalidate(getListServicePackagesQueryKey());
      setPackageDraft(emptyPackage());
      setPackageId(null);
      setNotice(packageId ? "Đã cập nhật gói dịch vụ." : "Đã tạo gói dịch vụ.");
    } catch (caught) { setError(messageFrom(caught)); }
  };

  const submitVoucher = async (event: FormEvent) => {
    event.preventDefault();
    clearNotice();
    if (!voucherDraft.packageId) {
      setError("Chọn gói dịch vụ áp dụng cho voucher.");
      return;
    }
    try {
      const payload = {
        ...voucherDraft,
        code: voucherDraft.code.trim().toUpperCase(),
        startsAt: toIso(voucherDraft.startsAt),
        expiresAt: toIso(voucherDraft.expiresAt),
      };
      if (voucherId) await updateVoucher.mutateAsync({ id: voucherId, data: payload });
      else await createVoucher.mutateAsync({ data: payload });
      await invalidate(getListPackageVouchersQueryKey());
      setVoucherDraft(emptyVoucher());
      setVoucherId(null);
      setNotice(voucherId ? "Đã cập nhật voucher." : "Đã tạo voucher.");
    } catch (caught) { setError(messageFrom(caught)); }
  };

  const submitBenefit = async (event: FormEvent) => {
    event.preventDefault();
    clearNotice();
    try {
      if (benefitId) await updateBenefit.mutateAsync({ id: benefitId, data: benefitDraft });
      else await createBenefit.mutateAsync({ data: benefitDraft });
      await invalidate(getListMembershipBenefitsQueryKey());
      setBenefitDraft(emptyBenefit());
      setBenefitId(null);
      setNotice(benefitId ? "Đã cập nhật quyền lợi." : "Đã tạo quyền lợi.");
    } catch (caught) { setError(messageFrom(caught)); }
  };

  const startEditProgram = (program: LoyaltyProgram) => {
    setProgramId(program.id);
    setProgramDraft({ ...program, startsAt: localDateTime(program.startsAt), endsAt: localDateTime(program.endsAt) });
    setProgramConditionsText(JSON.stringify(program.conditions ?? {}, null, 2));
    setProgramServiceCodesText(program.serviceCodes.join(", "));
    setProgramPartnerIdsText(program.partnerIds.join(", "));
    setProgramBranchIdsText(program.branchIds.join(", "));
    clearNotice();
  };
  const startEditPackage = (item: ServicePackage) => {
    setPackageId(item.id);
    setPackageDraft({ ...item });
    clearNotice();
  };
  const startEditVoucher = (item: PackageVoucher) => {
    setVoucherId(item.id);
    setVoucherDraft({ ...item, startsAt: localDateTime(item.startsAt), expiresAt: localDateTime(item.expiresAt) });
    clearNotice();
  };
  const startEditBenefit = (item: MembershipBenefitInput & { id: number }) => {
    setBenefitId(item.id);
    setBenefitDraft({ ...item });
    clearNotice();
  };

  const runProgramAction = async (id: number, action: "submit" | "approve" | "publish" | "suspend", note = "") => {
    clearNotice();
    try {
      if (action === "submit") await submitProgramAction.mutateAsync({ id, data: { note } });
      if (action === "approve") await approveProgramAction.mutateAsync({ id, data: { note } });
      if (action === "publish") await publishProgramAction.mutateAsync({ id, data: { note } });
      if (action === "suspend") await suspendProgramAction.mutateAsync({ id, data: { note } });
      await invalidate(getListLoyaltyProgramsQueryKey());
      setNotice(action === "submit" ? "Đã gửi chương trình chờ duyệt." :
        action === "approve" ? "Đã phê duyệt chương trình." :
          action === "publish" ? "Đã công bố chương trình." : "Đã tạm dừng chương trình.");
    } catch (caught) { setError(messageFrom(caught)); }
  };

  return (
    <Module>
      <PageHeading
        eyebrow="Khách hàng · chương trình dùng chung"
        title="Gói dịch vụ & quyền lợi"
        description="Quản lý chương trình, lượt rửa, phạm vi áp dụng, voucher và quyền lợi hội viên trên dữ liệu thật."
      />
      <div className="mb-5 flex gap-2 overflow-x-auto border-b border-[#dce7e5]" role="tablist" aria-label="Quản lý quyền lợi khách hàng">
        {tabs.map((item) => (
          <button
            key={item.id}
            role="tab"
            aria-selected={tab === item.id}
            onClick={() => { setTab(item.id); clearNotice(); }}
            className={`shrink-0 border-b-2 px-3 py-3 text-sm font-semibold transition ${tab === item.id ? "border-[#176c70] text-[#176c70]" : "border-transparent text-[#718481] hover:text-[#31575a]"}`}
          >
            {item.label}
          </button>
        ))}
      </div>
      <p className="mb-4 text-xs text-[#718481]">{tabs.find((item) => item.id === tab)?.hint}</p>
      <div className="mb-4 space-y-2">
        <Feedback message={notice} />
        <Feedback message={error} error />
      </div>

      {tab === "programs" && (
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1.35fr)_minmax(320px,.75fr)]">
          <Panel className="overflow-hidden">
            <div className="border-b border-[#e2ebe8] px-5 py-4"><h2 className="font-semibold text-[#304649]">Chương trình</h2><p className="mt-1 text-xs text-[#81918e]">Trạng thái dừng hoặc kết thúc sẽ chặn cấp gói mới.</p></div>
            {programsQuery.isLoading || programsQuery.isError || !programsQuery.data?.length ? (
              <QueryState loading={programsQuery.isLoading} error={programsQuery.error} onRetry={() => void programsQuery.refetch()} empty={!programsQuery.isLoading && !programsQuery.isError} emptyTitle="Chưa có chương trình" />
            ) : (
              <div className="divide-y divide-[#edf1ef]">
                {programsQuery.data.map((program) => (
                  <div key={program.id} className="space-y-3 px-5 py-4" data-testid={`program-row-${program.id}`}>
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2"><p className="font-semibold text-[#304649]">{program.programName}</p><StatusTag value={program.status} /><span className="rounded-full bg-[#eef5f2] px-2 py-1 text-[10px] text-[#53716a]">v{program.version}</span></div>
                        <p className="mt-1 font-mono text-[10px] text-[#82918e]">{program.programCode} · {formatDate(program.startsAt)} – {formatDate(program.endsAt)}</p>
                        <p className="mt-1 text-xs text-[#718481]">{program.description || "Không có mô tả"}</p>
                        <p className="mt-1 text-[10px] text-[#82918e]">{program.targetAudience.join(", ")} · {program.salesChannels.join(", ")} · {program.branchIds.length ? `${program.branchIds.length} cơ sở` : "toàn mạng lưới"}</p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {program.status === "draft" && <ActionButton kind="secondary" onClick={() => void runProgramAction(program.id, "submit")} disabled={saving}><Send size={13} />Gửi duyệt</ActionButton>}
                        {program.status === "pending_review" && <ActionButton kind="secondary" onClick={() => void runProgramAction(program.id, "approve")} disabled={saving}><BadgeCheck size={13} />Phê duyệt</ActionButton>}
                        {program.status === "approved" && <ActionButton onClick={() => void runProgramAction(program.id, "publish")} disabled={saving}><Rocket size={13} />Công bố</ActionButton>}
                        {program.status === "active" && <ActionButton kind="secondary" onClick={() => {
                          const reason = window.prompt("Nhập lý do tạm dừng chương trình");
                          if (reason?.trim()) void runProgramAction(program.id, "suspend", reason.trim());
                        }} disabled={saving}><Pause size={13} />Tạm dừng</ActionButton>}
                        {program.status === "draft" && <button onClick={() => startEditProgram(program)} className="rounded-lg border border-[#d5e1de] p-2 text-[#55736e] hover:bg-white" aria-label={`Sửa ${program.programName}`}><Edit3 size={15} /></button>}
                        <button onClick={() => setHistoryProgramId(historyProgramId === program.id ? null : program.id)} className="rounded-lg border border-[#d5e1de] p-2 text-[#55736e] hover:bg-white" aria-label={`Lịch sử ${program.programName}`} data-testid={`button-program-history-${program.id}`}><History size={15} /></button>
                      </div>
                    </div>
                    {historyProgramId === program.id && (
                      <div className="rounded-xl border border-[#dce7e5] bg-[#f7faf9] p-3" data-testid={`program-history-${program.id}`}>
                        <p className="text-xs font-semibold text-[#385052]">Lịch sử phiên bản và duyệt</p>
                        {programHistoryQuery.isLoading ? <p className="mt-2 text-xs text-[#718481]">Đang tải lịch sử…</p> :
                          programHistoryQuery.isError ? <button onClick={() => void programHistoryQuery.refetch()} className="mt-2 text-xs text-red-700">Không tải được lịch sử. Thử lại</button> :
                            <div className="mt-2 grid gap-3 md:grid-cols-2">
                              <div className="space-y-1">{(programHistoryQuery.data?.versions ?? []).map((version) => <p key={version.id} className="text-[11px] text-[#526c69]">v{version.version} · {version.status} · {formatDate(version.createdAt)}</p>)}</div>
                              <div className="space-y-1">{(programHistoryQuery.data?.events ?? []).map((item) => <p key={item.id} className="text-[11px] text-[#526c69]">{item.eventType} · {item.note || "—"} · {formatDate(item.createdAt)}</p>)}</div>
                            </div>}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Panel>
          <Panel className="p-5">
            <h2 className="font-semibold text-[#304649]">{programId ? "Cập nhật chương trình" : "Tạo chương trình"}</h2>
            <form onSubmit={submitProgram} className="mt-4 space-y-3">
              <FormField label="Mã chương trình"><input required maxLength={40} value={programDraft.programCode} onChange={(e) => setProgramDraft({ ...programDraft, programCode: e.target.value.toUpperCase() })} className={textInputClass()} /></FormField>
              <FormField label="Tên chương trình"><input required maxLength={120} value={programDraft.programName} onChange={(e) => setProgramDraft({ ...programDraft, programName: e.target.value })} className={textInputClass()} /></FormField>
              <FormField label="Loại chương trình"><select value={programDraft.programType} onChange={(e) => setProgramDraft({ ...programDraft, programType: e.target.value as LoyaltyProgramInput["programType"] })} className={textInputClass()}><option value="loyalty">Tích lũy thành viên</option><option value="promotion">Khuyến mại</option><option value="enterprise">Doanh nghiệp / đội xe</option></select></FormField>
              <FormField label="Mô tả và điều kiện"><textarea maxLength={1000} value={programDraft.description} onChange={(e) => setProgramDraft({ ...programDraft, description: e.target.value })} className={`${textInputClass()} min-h-20 py-2`} /></FormField>
              <fieldset className="space-y-2"><legend className="text-xs font-semibold text-[#385052]">Đối tượng áp dụng</legend><div className="flex flex-wrap gap-x-4 gap-y-2">{(["individual", "business", "fleet", "member"] as const).map((item) => <label key={item} className="flex items-center gap-2 text-xs text-[#526c69]"><input type="checkbox" checked={programDraft.targetAudience.includes(item)} onChange={(e) => setProgramDraft({ ...programDraft, targetAudience: e.target.checked ? [...programDraft.targetAudience, item] : programDraft.targetAudience.filter((value) => value !== item) })} />{item}</label>)}</div></fieldset>
              <fieldset className="space-y-2"><legend className="text-xs font-semibold text-[#385052]">Loại xe áp dụng</legend><div className="flex flex-wrap gap-x-4 gap-y-2">{vehicles.map((item) => <label key={item} className="flex items-center gap-2 text-xs text-[#526c69]"><input type="checkbox" checked={programDraft.coveredVehicleTypes.includes(item)} onChange={(e) => setProgramDraft({ ...programDraft, coveredVehicleTypes: e.target.checked ? [...programDraft.coveredVehicleTypes, item] : programDraft.coveredVehicleTypes.filter((value) => value !== item) })} />{vehicleLabels[item]}</label>)}</div></fieldset>
              <fieldset className="space-y-2"><legend className="text-xs font-semibold text-[#385052]">Kênh bán</legend><div className="flex flex-wrap gap-x-4 gap-y-2">{(["admin", "partner", "customer", "voucher"] as const).map((item) => <label key={item} className="flex items-center gap-2 text-xs text-[#526c69]"><input type="checkbox" checked={programDraft.salesChannels.includes(item)} onChange={(e) => setProgramDraft({ ...programDraft, salesChannels: e.target.checked ? [...programDraft.salesChannels, item] : programDraft.salesChannels.filter((value) => value !== item) })} />{item}</label>)}</div></fieldset>
              <div className="grid gap-3 sm:grid-cols-2"><FormField label="Mã dịch vụ (phân tách bằng dấu phẩy)"><input value={programServiceCodesText} onChange={(e) => setProgramServiceCodesText(e.target.value)} className={textInputClass()} /></FormField><FormField label="ID đối tác (UUID, phân tách bằng dấu phẩy)"><input value={programPartnerIdsText} onChange={(e) => setProgramPartnerIdsText(e.target.value)} className={textInputClass()} /></FormField></div>
              <FormField label="ID cơ sở áp dụng (trống = toàn mạng lưới)"><input value={programBranchIdsText} onChange={(e) => setProgramBranchIdsText(e.target.value)} className={textInputClass()} /></FormField>
              <FormField label="Điều kiện chi tiết (JSON)"><textarea value={programConditionsText} onChange={(e) => setProgramConditionsText(e.target.value)} className={`${textInputClass()} min-h-24 py-2 font-mono text-xs`} /></FormField>
              <div className="grid gap-3 sm:grid-cols-2">
                <FormField label="Bắt đầu"><input type="datetime-local" value={localDateTime(programDraft.startsAt)} onChange={(e) => setProgramDraft({ ...programDraft, startsAt: e.target.value || null })} className={textInputClass()} /></FormField>
                <FormField label="Kết thúc"><input type="datetime-local" value={localDateTime(programDraft.endsAt)} onChange={(e) => setProgramDraft({ ...programDraft, endsAt: e.target.value || null })} className={textInputClass()} /></FormField>
              </div>
              <p className="rounded-lg bg-[#f2f7f4] px-3 py-2 text-[11px] text-[#607771]">Lưu ở trạng thái nháp. Người tạo gửi duyệt; quản trị viên khác phê duyệt rồi mới công bố.</p>
              <div className="flex gap-2"><ActionButton type="submit" disabled={saving || programDraft.targetAudience.length === 0 || programDraft.coveredVehicleTypes.length === 0 || programDraft.salesChannels.length === 0}><SubmitLabel pending={saving}>{programId ? "Lưu bản nháp" : "Tạo bản nháp"}</SubmitLabel></ActionButton>{programId && <ActionButton kind="secondary" onClick={() => { setProgramDraft(emptyProgram()); setProgramId(null); setProgramConditionsText("{}"); setProgramServiceCodesText(""); setProgramPartnerIdsText(""); setProgramBranchIdsText(""); }}><X size={14} />Hủy</ActionButton>}</div>
            </form>
          </Panel>
        </div>
      )}

      {tab === "packages" && (
        <>
        <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {[
            ["Tổng gói", allPackages.length, "Danh mục master"],
            ["Đang bán", allPackages.filter((item) => item.status === "active").length, "Có thể gán cho đối tác"],
            ["Bản nháp", allPackages.filter((item) => item.status === "draft").length, "Có thể chỉnh cấu hình"],
            ["Tạm dừng / lưu trữ", allPackages.filter((item) => ["suspended", "archived"].includes(item.status)).length, "Không mở bán mới"],
          ].map(([label, value, hint]) => <Panel key={label} className="p-4"><p className="text-xs font-semibold text-[#718481]">{label}</p><p className="mt-1 text-2xl font-bold tracking-tight text-[#304649]">{value}</p><p className="mt-1 text-[10px] text-[#81918e]">{hint}</p></Panel>)}
        </div>
        <div className="mb-4 grid gap-3 sm:grid-cols-[1fr_220px]">
          <label className="relative block"><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#81918e]" /><input value={packageSearch} onChange={(event) => setPackageSearch(event.target.value)} placeholder="Tìm theo mã, tên hoặc mô tả gói" className={`${textInputClass()} pl-9`} aria-label="Tìm gói dịch vụ" /></label>
          <select value={packageStatusFilter} onChange={(event) => setPackageStatusFilter(event.target.value)} className={textInputClass()} aria-label="Lọc trạng thái gói"><option value="all">Tất cả trạng thái</option><option value="draft">Nháp</option><option value="active">Đang bán</option><option value="suspended">Tạm dừng</option><option value="archived">Lưu trữ</option></select>
        </div>
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1.35fr)_minmax(340px,.75fr)]">
          <Panel className="overflow-hidden">
            <div className="border-b border-[#e2ebe8] px-5 py-4"><h2 className="font-semibold text-[#304649]">Danh mục gói</h2><p className="mt-1 text-xs text-[#81918e]">{packagesQuery.data?.length ?? 0} gói · phạm vi được chụp tại thời điểm cấp.</p></div>
            {packagesQuery.isLoading || packagesQuery.isError || !allPackages.length ? (
              <QueryState loading={packagesQuery.isLoading} error={packagesQuery.error} onRetry={() => void packagesQuery.refetch()} empty={!packagesQuery.isLoading && !packagesQuery.isError} emptyTitle="Chưa có gói dịch vụ" />
            ) : (
              <div className="divide-y divide-[#edf1ef]">
                {visiblePackages.map((item) => (
                  <div key={item.id} className="flex flex-wrap items-start justify-between gap-3 px-5 py-4">
                    <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><p className="font-semibold text-[#304649]">{item.packageName}</p><StatusTag value={item.status} /><span className="rounded-full bg-[#eef5f2] px-2 py-1 text-[10px] text-[#53716a]">{item.commerceType}</span></div><p className="mt-1 font-mono text-[10px] text-[#82918e]">{item.packageCode} · {item.includedUses} lượt · {item.validDays ? `${item.validDays} ngày` : "Không hết hạn"}</p><p className="mt-1 text-xs text-[#718481]">{money(item.price)} · {item.branchIds.length ? `${item.branchIds.length} cơ sở` : "Toàn mạng lưới"}</p><p className="mt-1 text-[10px] text-[#879693]">{item.coveredVehicleTypes.map((key) => vehicleLabels[key]).join(", ")} · {item.coveredModes.map((key) => modeLabels[key]).join(", ")}</p><p className="mt-1 text-[10px] text-[#879693]">{item.benefits?.map((benefit) => `${benefit.benefitName} × ${benefit.quantity}`).join(" · ")}</p></div>
                    <div className="flex gap-2"><button onClick={() => startEditPackage(item)} className="rounded-lg border border-[#d5e1de] px-3 py-2 text-xs font-semibold text-[#55736e] hover:bg-white" aria-label={item.status === "draft" ? `Sửa ${item.packageName}` : `Quản lý trạng thái ${item.packageName}`}><Edit3 size={14} className="mr-1 inline" />{item.status === "draft" ? "Sửa nháp" : "Trạng thái"}</button><Link href={`/configuration/programs-packages/package-items?packageId=${item.id}`} className="rounded-lg border border-[#d5e1de] px-3 py-2 text-xs font-semibold text-[#55736e] hover:bg-white">Cấu phần</Link></div>
                  </div>
                ))}
                {!visiblePackages.length && <p className="p-8 text-center text-sm text-[#718481]">Không có gói phù hợp với điều kiện tìm kiếm.</p>}
              </div>
            )}
          </Panel>
          <Panel className="p-5">
            <h2 className="font-semibold text-[#304649]">{packageId ? "Cập nhật gói" : "Tạo gói dịch vụ"}</h2>
            {packageFieldsLocked && <p className="mt-2 rounded-lg bg-[#fff8e8] px-3 py-2 text-[11px] leading-5 text-[#765d21]">Điều kiện, giá và quyền lợi đã phát hành được khóa để giữ nguyên lịch sử bán. Chỉ có thể đổi trạng thái; tạo gói mới nếu cần thay đổi cấu hình.</p>}
            {packageId && <Link href={`/configuration/programs-packages/package-items?packageId=${packageId}`} className="mt-3 inline-flex rounded-lg border border-[#cbdad7] px-3 py-2 text-xs font-semibold text-[#315f5a] hover:bg-[#f2f7f4]">Mở cấu hình dịch vụ và add-on</Link>}
            <form onSubmit={submitPackage} className="mt-4 space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <FormField label="Mã gói"><input required maxLength={40} disabled={packageFieldsLocked} value={packageDraft.packageCode} onChange={(e) => setPackageDraft({ ...packageDraft, packageCode: e.target.value.toUpperCase() })} className={textInputClass()} /></FormField>
                <FormField label="Tên gói"><input required maxLength={120} disabled={packageFieldsLocked} value={packageDraft.packageName} onChange={(e) => setPackageDraft({ ...packageDraft, packageName: e.target.value })} className={textInputClass()} /></FormField>
              </div>
              <FormField label="Loại thương mại"><select data-testid="select-package-commerce-type" disabled={packageFieldsLocked} value={packageDraft.commerceType} onChange={(e) => {
                const commerceType = e.target.value as ServicePackageInput["commerceType"];
                setPackageDraft({
                  ...packageDraft,
                  commerceType,
                  benefits: commerceType === "wash_uses" ? emptyPackage().benefits : [],
                });
              }} className={textInputClass()}><option value="wash_uses">Gói lượt rửa</option><option value="service_bundle">Gói dịch vụ</option><option value="discount_bundle">Gói giảm giá</option><option value="corporate">Gói doanh nghiệp</option></select></FormField>
              <FormField label="Chương trình"><select disabled={packageFieldsLocked} value={packageDraft.programId ?? ""} onChange={(e) => setPackageDraft({ ...packageDraft, programId: e.target.value ? Number(e.target.value) : null })} className={textInputClass()}><option value="">Không gắn chương trình</option>{(programsQuery.data ?? []).map((program) => <option key={program.id} value={program.id}>{program.programName} · {program.status}</option>)}</select></FormField>
              <FormField label="Mô tả / điều kiện"><textarea maxLength={1000} disabled={packageFieldsLocked} value={packageDraft.description} onChange={(e) => setPackageDraft({ ...packageDraft, description: e.target.value })} className={`${textInputClass()} min-h-16 py-2`} /></FormField>
              <div className="grid gap-3 sm:grid-cols-3">
                <FormField label="Giá (VND)"><input type="number" min={0} required disabled={packageFieldsLocked} value={packageDraft.price} onChange={(e) => setPackageDraft({ ...packageDraft, price: Number(e.target.value) })} className={textInputClass()} /></FormField>
                <FormField label="Số lượt"><input type="number" min={1} required disabled={packageFieldsLocked} value={packageDraft.includedUses} onChange={(e) => setPackageDraft({ ...packageDraft, includedUses: Number(e.target.value) })} className={textInputClass()} /></FormField>
                <FormField label="Hiệu lực (ngày)"><input type="number" min={1} disabled={packageFieldsLocked} value={packageDraft.validDays ?? ""} onChange={(e) => setPackageDraft({ ...packageDraft, validDays: e.target.value ? Number(e.target.value) : null })} className={textInputClass()} /></FormField>
              </div>
              <fieldset className="space-y-2"><legend className="text-xs font-semibold text-[#385052]">Đối tượng mua</legend><div className="flex flex-wrap gap-x-4 gap-y-2">{(["individual", "business", "fleet", "member"] as const).map((item) => <label key={item} className="flex items-center gap-2 text-xs text-[#526c69]"><input data-testid={`checkbox-package-audience-${item}`} type="checkbox" disabled={packageFieldsLocked} checked={packageDraft.targetAudience.includes(item)} onChange={(e) => setPackageDraft({ ...packageDraft, targetAudience: e.target.checked ? [...packageDraft.targetAudience, item] : packageDraft.targetAudience.filter((value) => value !== item) })} />{item}</label>)}</div></fieldset>
              <fieldset className="space-y-2"><legend className="text-xs font-semibold text-[#385052]">Kênh bán</legend><div className="flex flex-wrap gap-x-4 gap-y-2">{(["admin", "partner", "customer", "voucher"] as const).map((item) => <label key={item} className="flex items-center gap-2 text-xs text-[#526c69]"><input data-testid={`checkbox-package-channel-${item}`} type="checkbox" disabled={packageFieldsLocked} checked={packageDraft.salesChannels.includes(item)} onChange={(e) => setPackageDraft({ ...packageDraft, salesChannels: e.target.checked ? [...packageDraft.salesChannels, item] : packageDraft.salesChannels.filter((value) => value !== item) })} />{item}</label>)}</div></fieldset>
              <div className="rounded-xl border border-[#e2ebe8] bg-[#f8fbf9] p-3">
                <p className="text-xs font-semibold text-[#385052]">Quyền lợi gói</p>
                {packageBenefitPreview.length ? <div className="mt-2 space-y-1">{packageBenefitPreview.map((benefit, index) => <p key={`${benefit.benefitName}-${index}`} className="text-xs text-[#526c69]">{benefit.benefitName} · {benefit.quantity} lượt / đơn vị</p>)}</div> : <p className="mt-1 text-xs leading-5 text-[#718481]">Chưa có cấu phần. Lưu bản nháp trước, sau đó thêm dịch vụ/add-on trong Package Items. Gói chưa thể mở bán khi chưa có quyền lợi.</p>}
                {packageId && <Link href={`/configuration/programs-packages/package-items?packageId=${packageId}`} className="mt-2 inline-flex text-xs font-semibold text-[#176c70] hover:underline">Cấu hình dịch vụ và add-on →</Link>}
              </div>
              <fieldset className="space-y-2"><legend className="text-xs font-semibold text-[#385052]">Áp dụng cho loại xe</legend><div className="flex flex-wrap gap-x-4 gap-y-2">{vehicles.map((item) => <label key={item} className="flex items-center gap-2 text-xs text-[#526c69]"><input type="checkbox" disabled={packageFieldsLocked} checked={packageDraft.coveredVehicleTypes.includes(item)} onChange={(e) => setPackageDraft({ ...packageDraft, coveredVehicleTypes: e.target.checked ? [...packageDraft.coveredVehicleTypes, item] : packageDraft.coveredVehicleTypes.filter((value) => value !== item) })} />{vehicleLabels[item]}</label>)}</div></fieldset>
              <fieldset className="space-y-2"><legend className="text-xs font-semibold text-[#385052]">Hình thức rửa</legend><div className="flex flex-wrap gap-x-4 gap-y-2">{modes.map((item) => <label key={item} className="flex items-center gap-2 text-xs text-[#526c69]"><input type="checkbox" disabled={packageFieldsLocked} checked={packageDraft.coveredModes.includes(item)} onChange={(e) => setPackageDraft({ ...packageDraft, coveredModes: e.target.checked ? [...packageDraft.coveredModes, item] : packageDraft.coveredModes.filter((value) => value !== item) })} />{modeLabels[item]}</label>)}</div></fieldset>
              <fieldset className="space-y-2"><legend className="text-xs font-semibold text-[#385052]">Cơ sở áp dụng</legend><label className="flex items-center gap-2 text-xs text-[#526c69]"><input type="checkbox" disabled={packageFieldsLocked} checked={!packageDraft.branchIds.length} onChange={(e) => setPackageDraft({ ...packageDraft, branchIds: e.target.checked ? [] : (branchesQuery.data ?? []).slice(0, 1).map((branch) => branch.id) })} />Toàn mạng lưới</label>{!packageDraft.branchIds.length ? <p className="text-[10px] text-[#81918e]">Gói có thể sử dụng tại tất cả cơ sở.</p> : <div className="max-h-28 space-y-1 overflow-y-auto rounded-lg border border-[#e0e9e5] p-2">{(branchesQuery.data ?? []).map((branch) => <label key={branch.id} className="flex items-center gap-2 text-xs text-[#526c69]"><input type="checkbox" disabled={packageFieldsLocked} checked={packageDraft.branchIds.includes(branch.id)} onChange={(e) => setPackageDraft({ ...packageDraft, branchIds: e.target.checked ? [...packageDraft.branchIds, branch.id] : packageDraft.branchIds.filter((id) => id !== branch.id) })} />{branch.name}</label>)}</div>}</fieldset>
              <FormField label="Trạng thái"><select value={packageDraft.status} onChange={(e) => setPackageDraft({ ...packageDraft, status: e.target.value as ServicePackageInput["status"] })} className={textInputClass()}>{packageStatusOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></FormField>
              {!packageCanBeActive && <p className="rounded-lg bg-[#fff8e8] px-3 py-2 text-[11px] text-[#765d21]">Chương trình liên kết chưa hoạt động; gói cần ở trạng thái nháp cho đến khi chương trình được công bố và còn hiệu lực.</p>}
              <div className="flex gap-2"><ActionButton type="submit" disabled={saving || branchesQuery.isLoading || packageStatusOptions.length === 1 && packageDraft.status === "archived"}><SubmitLabel pending={saving}>{packageId ? "Lưu thay đổi" : "Tạo gói"}</SubmitLabel></ActionButton>{packageId && <ActionButton kind="secondary" onClick={() => { setPackageDraft(emptyPackage()); setPackageId(null); }}><X size={14} />Hủy</ActionButton>}</div>
            </form>
          </Panel>
        </div>
        </>
      )}

      {tab === "vouchers" && (
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1.35fr)_minmax(320px,.75fr)]">
          <Panel className="overflow-hidden">
            <div className="border-b border-[#e2ebe8] px-5 py-4"><h2 className="font-semibold text-[#304649]">Mã voucher</h2><p className="mt-1 text-xs text-[#81918e]">Mỗi khách hàng đổi một lần cho từng mã; số lượt dùng được khóa khi đổi.</p></div>
            {vouchersQuery.isLoading || vouchersQuery.isError || !vouchersQuery.data?.length ? (
              <QueryState loading={vouchersQuery.isLoading} error={vouchersQuery.error} onRetry={() => void vouchersQuery.refetch()} empty={!vouchersQuery.isLoading && !vouchersQuery.isError} emptyTitle="Chưa có voucher" />
            ) : (
              <div className="divide-y divide-[#edf1ef]">
                {vouchersQuery.data.map((voucher) => (
                  <div key={voucher.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                    <div><p className="font-mono font-bold tracking-wide text-[#304649]">{voucher.code}</p><p className="mt-1 text-xs text-[#718481]">{packagesQuery.data?.find((item) => item.id === voucher.packageId)?.packageName ?? `Gói #${voucher.packageId}`} · {voucher.redeemedCount}/{voucher.maxRedemptions ?? "∞"} lượt đổi</p><p className="mt-1 text-[10px] text-[#879693]">{formatDate(voucher.startsAt)} – {formatDate(voucher.expiresAt)}</p></div>
                    <div className="flex items-center gap-2"><StatusTag value={voucher.status} /><button onClick={() => startEditVoucher(voucher)} className="rounded-lg border border-[#d5e1de] p-2 text-[#55736e] hover:bg-white" aria-label={`Sửa voucher ${voucher.code}`}><Edit3 size={15} /></button></div>
                  </div>
                ))}
              </div>
            )}
          </Panel>
          <Panel className="p-5">
            <h2 className="font-semibold text-[#304649]">{voucherId ? "Cập nhật voucher" : "Tạo voucher"}</h2>
            <form onSubmit={submitVoucher} className="mt-4 space-y-3">
              <FormField label="Mã voucher"><input required maxLength={60} value={voucherDraft.code} onChange={(e) => setVoucherDraft({ ...voucherDraft, code: e.target.value.toUpperCase() })} className={textInputClass()} /></FormField>
              <FormField label="Gói dịch vụ"><select required value={voucherDraft.packageId || ""} onChange={(e) => setVoucherDraft({ ...voucherDraft, packageId: Number(e.target.value) })} className={textInputClass()}><option value="">Chọn gói</option>{(packagesQuery.data ?? []).map((item) => <option key={item.id} value={item.id}>{item.packageName} · {item.includedUses} lượt</option>)}</select></FormField>
              <FormField label="Giới hạn đổi"><input type="number" min={1} value={voucherDraft.maxRedemptions ?? ""} onChange={(e) => setVoucherDraft({ ...voucherDraft, maxRedemptions: e.target.value ? Number(e.target.value) : null })} className={textInputClass()} placeholder="Để trống nếu không giới hạn" /></FormField>
              <div className="grid gap-3 sm:grid-cols-2"><FormField label="Bắt đầu"><input type="datetime-local" value={localDateTime(voucherDraft.startsAt)} onChange={(e) => setVoucherDraft({ ...voucherDraft, startsAt: e.target.value || null })} className={textInputClass()} /></FormField><FormField label="Hết hạn"><input type="datetime-local" value={localDateTime(voucherDraft.expiresAt)} onChange={(e) => setVoucherDraft({ ...voucherDraft, expiresAt: e.target.value || null })} className={textInputClass()} /></FormField></div>
              <FormField label="Trạng thái"><select value={voucherDraft.status} onChange={(e) => setVoucherDraft({ ...voucherDraft, status: e.target.value as PackageVoucherInput["status"] })} className={textInputClass()}><option value="active">Đang hoạt động</option><option value="paused">Tạm dừng</option><option value="expired">Đã hết hạn</option></select></FormField>
              <div className="flex gap-2"><ActionButton type="submit" disabled={saving || packagesQuery.isLoading}><SubmitLabel pending={saving}>{voucherId ? "Lưu thay đổi" : "Tạo voucher"}</SubmitLabel></ActionButton>{voucherId && <ActionButton kind="secondary" onClick={() => { setVoucherDraft(emptyVoucher()); setVoucherId(null); }}><X size={14} />Hủy</ActionButton>}</div>
            </form>
          </Panel>
        </div>
      )}

      {tab === "benefits" && (
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1.35fr)_minmax(320px,.75fr)]">
          <Panel className="overflow-hidden">
            <div className="border-b border-[#e2ebe8] px-5 py-4"><h2 className="font-semibold text-[#304649]">Quyền lợi theo hạng</h2><p className="mt-1 text-xs text-[#81918e]">Customer 360 và hồ sơ hội viên lấy nội dung từ cấu hình này.</p></div>
            {benefitsQuery.isLoading || benefitsQuery.isError || !benefitsQuery.data?.length ? (
              <QueryState loading={benefitsQuery.isLoading} error={benefitsQuery.error} onRetry={() => void benefitsQuery.refetch()} empty={!benefitsQuery.isLoading && !benefitsQuery.isError} emptyTitle="Chưa có quyền lợi cấu hình" />
            ) : (
              <div className="divide-y divide-[#edf1ef]">
                {benefitsQuery.data.map((benefit) => (
                  <div key={benefit.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                    <div><p className="font-semibold text-[#304649]">{benefit.benefitName} <span className="ml-1 rounded-full bg-[#edf5f2] px-2 py-0.5 text-[10px] capitalize text-[#55736e]">{benefit.tier}</span></p><p className="mt-1 text-xs text-[#718481]">{benefit.description || "Không có mô tả"}{benefit.value != null ? ` · ${benefit.value}${benefit.benefitType === "discount_percent" ? "%" : ""}` : ""}</p><p className="mt-1 font-mono text-[10px] text-[#879693]">{benefit.benefitCode} · {benefit.benefitType}</p></div>
                    <div className="flex items-center gap-2"><StatusTag value={benefit.status} /><button onClick={() => startEditBenefit(benefit)} className="rounded-lg border border-[#d5e1de] p-2 text-[#55736e] hover:bg-white" aria-label={`Sửa quyền lợi ${benefit.benefitName}`}><Edit3 size={15} /></button></div>
                  </div>
                ))}
              </div>
            )}
          </Panel>
          <Panel className="p-5">
            <h2 className="font-semibold text-[#304649]">{benefitId ? "Cập nhật quyền lợi" : "Tạo quyền lợi"}</h2>
            <form onSubmit={submitBenefit} className="mt-4 space-y-3">
              <div className="grid gap-3 sm:grid-cols-2"><FormField label="Hạng"><select value={benefitDraft.tier} onChange={(e) => setBenefitDraft({ ...benefitDraft, tier: e.target.value as MembershipBenefitInput["tier"] })} className={textInputClass()}>{tiers.map((tier) => <option key={tier} value={tier}>{tier}</option>)}</select></FormField><FormField label="Mã quyền lợi"><input required maxLength={40} value={benefitDraft.benefitCode} onChange={(e) => setBenefitDraft({ ...benefitDraft, benefitCode: e.target.value.toUpperCase() })} className={textInputClass()} /></FormField></div>
              <FormField label="Tên quyền lợi"><input required maxLength={120} value={benefitDraft.benefitName} onChange={(e) => setBenefitDraft({ ...benefitDraft, benefitName: e.target.value })} className={textInputClass()} /></FormField>
              <FormField label="Mô tả"><textarea maxLength={500} value={benefitDraft.description} onChange={(e) => setBenefitDraft({ ...benefitDraft, description: e.target.value })} className={`${textInputClass()} min-h-16 py-2`} /></FormField>
              <div className="grid gap-3 sm:grid-cols-2"><FormField label="Loại quyền lợi"><select value={benefitDraft.benefitType} onChange={(e) => setBenefitDraft({ ...benefitDraft, benefitType: e.target.value as MembershipBenefitInput["benefitType"] })} className={textInputClass()}><option value="text">Thông tin</option><option value="discount_percent">Giảm giá (%)</option><option value="wallet_credit">Cộng ví</option><option value="wash_count">Lượt rửa</option></select></FormField><FormField label="Giá trị"><input type="number" min={0} value={benefitDraft.value ?? ""} onChange={(e) => setBenefitDraft({ ...benefitDraft, value: e.target.value ? Number(e.target.value) : null })} className={textInputClass()} placeholder="Không áp dụng" /></FormField></div>
              <FormField label="Trạng thái"><select value={benefitDraft.status} onChange={(e) => setBenefitDraft({ ...benefitDraft, status: e.target.value as MembershipBenefitInput["status"] })} className={textInputClass()}><option value="active">Đang áp dụng</option><option value="inactive">Tắt</option></select></FormField>
              <div className="flex gap-2"><ActionButton type="submit" disabled={saving}><SubmitLabel pending={saving}>{benefitId ? "Lưu thay đổi" : "Tạo quyền lợi"}</SubmitLabel></ActionButton>{benefitId && <ActionButton kind="secondary" onClick={() => { setBenefitDraft(emptyBenefit()); setBenefitId(null); }}><X size={14} />Hủy</ActionButton>}</div>
            </form>
          </Panel>
        </div>
      )}
    </Module>
  );
}

export default PackagesPage;
