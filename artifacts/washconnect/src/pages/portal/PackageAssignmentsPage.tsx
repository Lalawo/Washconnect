import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  getListPackageAssignmentsQueryKey,
  useCreatePartnerPackageAssignment,
  useCreateSitePackageAssignment,
  useListLocations,
  useListPackageAssignments,
  useListPartners,
  useListServicePackages,
  useReviewPartnerPackageAssignment,
  useReviewSitePackageAssignment,
  type PackageAssignment,
} from "@workspace/api-client-react";
import { Building2, Check, MapPinned, Send, X } from "lucide-react";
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

type Scope = "partner" | "site";
const today = () => new Date().toISOString().slice(0, 10);
const errorText = (error: unknown) => error instanceof Error
  ? error.message.replace(/^HTTP \d+ [^:]+:\s*/, "")
  : "Không thể lưu quyền gán.";

export default function PackageAssignmentsPage() {
  const cache = useQueryClient();
  const [scope, setScope] = useState<Scope>("partner");
  const [packageId, setPackageId] = useState("");
  const [partnerId, setPartnerId] = useState("");
  const [parentAssignmentId, setParentAssignmentId] = useState("");
  const [locationId, setLocationId] = useState("");
  const [salesEnabled, setSalesEnabled] = useState(true);
  const [redemptionEnabled, setRedemptionEnabled] = useState(true);
  const [sellingPrice, setSellingPrice] = useState("");
  const [effectiveFrom, setEffectiveFrom] = useState(today());
  const [effectiveTo, setEffectiveTo] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const packagesQuery = useListServicePackages(undefined);
  const partnersQuery = useListPartners();
  const locationsQuery = useListLocations();
  const assignmentsQuery = useListPackageAssignments();
  const assignments = assignmentsQuery.data ?? [];
  const partnerAssignments = assignments.filter((item) => item.scopeType === "partner");
  const eligibleParents = partnerAssignments.filter((item) => ["active", "approved"].includes(item.status));
  const selectedParent = eligibleParents.find((item) => item.id === Number(parentAssignmentId));
  const availableLocations = (locationsQuery.data ?? []).filter((item) =>
    item.status === "active" && item.partnerId === selectedParent?.partnerId,
  );

  const createPartner = useCreatePartnerPackageAssignment();
  const createSite = useCreateSitePackageAssignment();
  const reviewPartner = useReviewPartnerPackageAssignment();
  const reviewSite = useReviewSitePackageAssignment();
  const saving = createPartner.isPending || createSite.isPending || reviewPartner.isPending || reviewSite.isPending;

  const resetForm = () => {
    setPackageId("");
    setPartnerId("");
    setParentAssignmentId("");
    setLocationId("");
    setSalesEnabled(true);
    setRedemptionEnabled(true);
    setSellingPrice("");
    setEffectiveFrom(today());
    setEffectiveTo("");
  };
  const refresh = async () => cache.invalidateQueries({ queryKey: getListPackageAssignmentsQueryKey() });

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setNotice("");
    setError("");
    if (!salesEnabled && !redemptionEnabled) {
      setError("Chọn ít nhất một quyền: bán hoặc đổi tại trạm.");
      return;
    }
    if (effectiveTo && effectiveTo < effectiveFrom) {
      setError("Ngày kết thúc phải bằng hoặc sau ngày bắt đầu.");
      return;
    }
    try {
      if (scope === "partner") {
        if (!packageId || !partnerId) throw new Error("Chọn gói dịch vụ và đối tác.");
        await createPartner.mutateAsync({
          data: {
            packageId: Number(packageId),
            partnerId,
            salesEnabled,
            redemptionEnabled,
            effectiveFrom,
            effectiveTo: effectiveTo || null,
          },
        });
      } else {
        if (!parentAssignmentId || !locationId) throw new Error("Chọn quyền gán đối tác đã duyệt và trạm trực thuộc.");
        if ((salesEnabled && !selectedParent?.salesEnabled) || (redemptionEnabled && !selectedParent?.redemptionEnabled)) {
          throw new Error("Trạm không thể nhận quyền vượt quá quyền đã cấp cho đối tác.");
        }
        await createSite.mutateAsync({
          data: {
            partnerAssignmentId: Number(parentAssignmentId),
            locationId,
            salesEnabled,
            redemptionEnabled,
            sellingPriceOverride: sellingPrice === "" ? null : Number(sellingPrice),
            effectiveFrom,
            effectiveTo: effectiveTo || null,
          },
        });
      }
      await refresh();
      setNotice(scope === "partner"
        ? "Đã gửi quyền gán gói cho đối tác chờ phê duyệt."
        : "Đã gửi quyền gán gói cho trạm chờ phê duyệt.");
      resetForm();
    } catch (caught) {
      setError(errorText(caught));
    }
  };

  const decide = async (item: PackageAssignment, decision: "approve" | "reject" | "suspend") => {
    const reason = decision === "approve" ? "" : window.prompt(
      decision === "reject" ? "Nhập lý do từ chối" : "Nhập lý do tạm ngưng",
    ) ?? "";
    if (decision !== "approve" && !reason.trim()) return;
    setNotice("");
    setError("");
    try {
      const data = { decision, reason };
      if (item.scopeType === "partner") await reviewPartner.mutateAsync({ id: item.id, data });
      else await reviewSite.mutateAsync({ id: item.id, data });
      await refresh();
      setNotice(decision === "approve" ? "Đã phê duyệt quyền gán." : decision === "reject" ? "Đã từ chối quyền gán." : "Đã tạm ngưng quyền gán.");
    } catch (caught) { setError(errorText(caught)); }
  };

  const activePackages = (packagesQuery.data ?? []).filter((item) => item.status === "active");
  const partners = (partnersQuery.data ?? []).filter((item) => item.status === "active");
  const eligibleLocations = scope === "site" ? availableLocations : [];
  const visibleAssignments = assignments.filter((item) => item.scopeType === scope);

  return (
    <Module>
      <PageHeading
        eyebrow="Chương trình & gói · quyền áp dụng"
        title="Gán gói cho đối tác và trạm"
        description="Cấp riêng quyền bán và quyền đổi. Trạm chỉ nhận gói sau khi đối tác được duyệt; hệ thống kiểm tra dịch vụ, mô hình rửa và loại xe của trạm."
      />
      <div className="mb-4 flex gap-2 border-b border-[#dce7e5]" role="tablist" aria-label="Phạm vi gán gói">
        {([{ id: "partner" as const, label: "Đối tác", icon: Building2 }, { id: "site" as const, label: "Trạm rửa", icon: MapPinned }]).map((item) => {
          const Icon = item.icon;
          return <button key={item.id} role="tab" aria-selected={scope === item.id} onClick={() => { setScope(item.id); setError(""); setNotice(""); }}
            className={`inline-flex items-center gap-2 border-b-2 px-3 py-3 text-sm font-semibold ${scope === item.id ? "border-[#176c70] text-[#176c70]" : "border-transparent text-[#718481]"}`}>
            <Icon size={15} />{item.label}
          </button>;
        })}
      </div>
      <div className="mb-4 space-y-2"><Feedback message={notice} /><Feedback message={error} error /></div>

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.25fr)_minmax(340px,.75fr)]">
        <Panel className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-[#e2ebe8] px-4 py-3">
            <div><h2 className="text-sm font-semibold text-[#304649]">Quyền gán {scope === "partner" ? "đối tác" : "trạm"}</h2><p className="mt-1 text-[11px] text-[#81918e]">{visibleAssignments.length} bản ghi</p></div>
          </div>
          <QueryState loading={assignmentsQuery.isLoading} error={assignmentsQuery.error} onRetry={() => void assignmentsQuery.refetch()} empty={!assignmentsQuery.isLoading && !assignmentsQuery.isError && visibleAssignments.length === 0} emptyTitle="Chưa có quyền gán" />
          {!assignmentsQuery.isLoading && !assignmentsQuery.isError && visibleAssignments.length > 0 && <div className="divide-y divide-[#edf1ef]">
            {visibleAssignments.map((item) => <AssignmentRow key={`${item.scopeType}-${item.id}`} item={item} onDecision={(decision) => void decide(item, decision)} disabled={saving} />)}
          </div>}
        </Panel>

        <Panel className="p-4 sm:p-5">
          <h2 className="text-sm font-semibold text-[#304649]">{scope === "partner" ? "Gán gói cho đối tác" : "Gán gói cho trạm"}</h2>
          <p className="mt-1 text-xs leading-5 text-[#718481]">Yêu cầu mới ở trạng thái chờ duyệt; ngày hiệu lực quyết định thời điểm quyền bắt đầu áp dụng.</p>
          <form onSubmit={submit} className="mt-4 space-y-3">
            {scope === "partner" ? <>
              <FormField label="Gói đang hoạt động"><select required value={packageId} onChange={(event) => setPackageId(event.target.value)} className={textInputClass()}><option value="">Chọn gói</option>{activePackages.map((item) => <option key={item.id} value={item.id}>{item.packageCode} · {item.packageName}</option>)}</select></FormField>
              <FormField label="Đối tác"><select required value={partnerId} onChange={(event) => setPartnerId(event.target.value)} className={textInputClass()}><option value="">Chọn đối tác đang hoạt động</option>{partners.map((item) => <option key={item.id} value={item.id}>{item.partnerCode} · {item.partnerName}</option>)}</select></FormField>
            </> : <>
              <FormField label="Quyền gán cho đối tác đã duyệt"><select required value={parentAssignmentId} onChange={(event) => { setParentAssignmentId(event.target.value); setLocationId(""); }} className={textInputClass()}><option value="">Chọn gói/đối tác đã duyệt</option>{eligibleParents.map((item) => <option key={item.id} value={item.id}>{item.packageName} · {item.partnerName}</option>)}</select></FormField>
              <FormField label="Trạm trực thuộc đối tác"><select required value={locationId} onChange={(event) => setLocationId(event.target.value)} disabled={!selectedParent} className={textInputClass()}><option value="">Chọn trạm đang hoạt động</option>{eligibleLocations.map((item) => <option key={item.id} value={item.id}>{item.locationCode} · {item.locationName}</option>)}</select></FormField>
              {selectedParent && <p className="rounded-lg bg-[#f2f7f4] px-3 py-2 text-[11px] text-[#607771]">Gói: {selectedParent.packageName}. Quyền đối tác: {selectedParent.salesEnabled ? "bán" : ""}{selectedParent.salesEnabled && selectedParent.redemptionEnabled ? " + " : ""}{selectedParent.redemptionEnabled ? "đổi" : ""}.</p>}
              <FormField label="Giá bán riêng tại trạm (để trống = giá gói)"><input type="number" min={0} step={1000} value={sellingPrice} onChange={(event) => setSellingPrice(event.target.value)} className={textInputClass()} /></FormField>
            </>}
            <fieldset className="space-y-2"><legend className="text-xs font-semibold text-[#385052]">Quyền được cấp</legend>
              <label className="flex items-center gap-2 text-xs text-[#526c69]"><input type="checkbox" checked={salesEnabled} disabled={scope === "site" && Boolean(selectedParent) && !selectedParent?.salesEnabled} onChange={(event) => setSalesEnabled(event.target.checked)} />Được bán gói</label>
              <label className="flex items-center gap-2 text-xs text-[#526c69]"><input type="checkbox" checked={redemptionEnabled} disabled={scope === "site" && Boolean(selectedParent) && !selectedParent?.redemptionEnabled} onChange={(event) => setRedemptionEnabled(event.target.checked)} />Được đổi / sử dụng quyền lợi</label>
            </fieldset>
            <div className="grid gap-3 sm:grid-cols-2"><FormField label="Hiệu lực từ"><input required type="date" value={effectiveFrom} onChange={(event) => setEffectiveFrom(event.target.value)} className={textInputClass()} /></FormField><FormField label="Đến ngày"><input type="date" value={effectiveTo} onChange={(event) => setEffectiveTo(event.target.value)} className={textInputClass()} /></FormField></div>
            <div className="flex flex-wrap gap-2 border-t border-[#e5eeeb] pt-3"><ActionButton type="submit" disabled={saving || (scope === "partner" ? !activePackages.length || !partners.length : !eligibleParents.length)}><SubmitLabel pending={saving}><Send size={14} />Gửi phê duyệt</SubmitLabel></ActionButton><ActionButton kind="secondary" onClick={resetForm}><X size={14} />Xóa form</ActionButton></div>
            {(scope === "partner" && (packagesQuery.isError || partnersQuery.isError)) && <p className="text-xs text-red-700">Không tải được danh sách gói hoặc đối tác. Tải lại trang sau khi kiểm tra kết nối.</p>}
            {scope === "site" && locationsQuery.isError && <p className="text-xs text-red-700">Không tải được danh sách trạm.</p>}
          </form>
        </Panel>
      </div>
    </Module>
  );
}

function AssignmentRow({ item, onDecision, disabled }: {
  item: PackageAssignment;
  onDecision: (decision: "approve" | "reject" | "suspend") => void;
  disabled: boolean;
}) {
  return <div className="space-y-3 px-4 py-3">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><p className="text-sm font-semibold text-[#304649]">{item.packageName}</p><StatusTag value={item.status} /></div><p className="mt-1 text-xs text-[#718481]">{item.partnerName}{item.locationName ? ` · ${item.locationName}` : ""}</p><p className="mt-1 text-[10px] text-[#879693]">Quyền: {item.salesEnabled ? "Bán" : ""}{item.salesEnabled && item.redemptionEnabled ? " + " : ""}{item.redemptionEnabled ? "Đổi" : ""} · {item.effectiveFrom}{item.effectiveTo ? ` đến ${item.effectiveTo}` : " trở đi"}</p>{item.sellingPriceOverride !== null && <p className="mt-1 text-[10px] text-[#879693]">Giá trạm: {new Intl.NumberFormat("vi-VN").format(item.sellingPriceOverride)} ₫</p>}{item.reviewReason && <p className="mt-1 text-xs text-[#8b5b47]">Ghi chú: {item.reviewReason}</p>}</div>
      <div className="flex gap-2">{item.status === "submitted" && <><ActionButton kind="secondary" onClick={() => onDecision("reject")} disabled={disabled}><X size={13} />Từ chối</ActionButton><ActionButton onClick={() => onDecision("approve")} disabled={disabled}><Check size={13} />Duyệt</ActionButton></>}{item.status === "active" && <ActionButton kind="secondary" onClick={() => onDecision("suspend")} disabled={disabled}>Tạm ngưng</ActionButton>}</div>
    </div>
  </div>;
}
