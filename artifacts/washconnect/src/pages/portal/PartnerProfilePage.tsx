import { useState, type FormEvent } from "react";
import { PartnerRightsReviewPanel, PartnerServiceRights } from "./PartnerRightsPage";
import { FranchisePartnerSection } from "./FranchisePartnerSection";
import { useQueryClient } from "@tanstack/react-query";
import { Building2, Pencil, Phone, UsersRound } from "lucide-react";
import {
  getListOrganizationsQueryKey,
  getListPartnersQueryKey,
  useListOrganizations,
  useListPartners,
  useUpdatePartner,
  type Partner,
} from "@workspace/api-client-react";
import {
  ActionButton,
  Dialog,
  errorText,
  Feedback,
  FormField,
  Module,
  PageHeading,
  Panel,
  QueryState,
  StatusTag,
  SubmitLabel,
  textInputClass,
  useNotice,
  usePortalAuth,
} from "@/components/portal/PortalPrimitives";

export function PartnerProfilePage() {
  const client = useQueryClient();
  const { auth, query: authQuery } = usePortalAuth();
  const isPartner = Boolean(auth?.roles.some((role) => role.portalType === "partner"));
  const partnersQuery = useListPartners({
    query: {
      queryKey: getListPartnersQueryKey(),
      enabled: isPartner,
    },
  });
  const organizationsQuery = useListOrganizations({
    query: {
      queryKey: getListOrganizationsQueryKey(),
      enabled: isPartner,
    },
  });
  const update = useUpdatePartner();
  const [editing, setEditing] = useState<Partner | null>(null);
  const [partnerName, setPartnerName] = useState("");
  const [contactName, setContactName] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const { notice, setNotice } = useNotice();
  const partners = partnersQuery.data ?? [];
  const organizationName = (id: string) =>
    organizationsQuery.data?.find((organization) => organization.id === id)?.organizationName ??
    "Thông tin tổ chức chưa khả dụng";

  const canEdit = (partner: Partner) => Boolean(
    auth?.permissions.includes("tenancy.write") &&
    auth.scopes.some((scope) =>
      ["MANAGE", "ADMIN"].includes(scope.accessLevel.toUpperCase()) &&
      ((scope.scopeType === "PARTNER" && scope.scopeId === partner.id) ||
        (scope.scopeType === "ORGANIZATION" && scope.scopeId === partner.organizationId)),
    ),
  );

  const openEdit = (partner: Partner) => {
    setNotice({ message: "" });
    setEditing(partner);
    setPartnerName(partner.partnerName);
    setContactName(partner.contactName);
    setContactEmail(partner.contactEmail);
    setContactPhone(partner.contactPhone);
  };

  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editing || partnerName.trim().length < 2) {
      setNotice({ message: "Tên đối tác phải có ít nhất 2 ký tự.", error: true });
      return;
    }
    update.mutate(
      {
        id: editing.id,
        data: {
          partnerName: partnerName.trim(),
          contactName: contactName.trim(),
          contactEmail: contactEmail.trim(),
          contactPhone: contactPhone.trim(),
        },
      },
      {
        onSuccess: () => {
          void client.invalidateQueries({ queryKey: getListPartnersQueryKey() });
          setEditing(null);
          setNotice({ message: "Đã cập nhật hồ sơ trong phạm vi đối tác." });
        },
        onError: (error) => setNotice({ message: `Không thể cập nhật hồ sơ. ${errorText(error)}`, error: true }),
      },
    );
  };

  return (
    <Module>
      <PageHeading
        eyebrow="Không gian đối tác / hồ sơ"
        title="Hồ sơ đối tác"
        description="Thông tin hiển thị và đầu mối liên hệ của những đối tác được cấp cho tài khoản này."
      />
      {notice.message && <div className="mb-4"><Feedback message={notice.message} error={notice.error} /></div>}
      {!isPartner && !authQuery.isLoading ? (
        <Panel className="p-8 text-center"><p className="font-semibold text-[#334b4d]">Tài khoản không thuộc portal Partner</p><p className="mt-1 text-xs text-[#7b8e8c]">Hồ sơ đối tác chỉ hiển thị với tài khoản được cấp vai trò đối tác.</p></Panel>
      ) : partnersQuery.isLoading || authQuery.isLoading ? (
        <Panel><QueryState loading onRetry={() => void partnersQuery.refetch()} /></Panel>
      ) : partnersQuery.isError ? (
        <Panel><QueryState loading={false} error={partnersQuery.error} onRetry={() => void partnersQuery.refetch()} /></Panel>
      ) : partners.length ? (
        <div className="grid gap-3 xl:grid-cols-2">
          {partners.map((partner) => {
            const editable = canEdit(partner);
            return (
              <Panel key={partner.id} className="overflow-hidden transition-shadow hover:shadow-[0_8px_22px_rgba(29,70,65,.08)]" data-testid={`partner-profile-${partner.id}`}>
                <div className="flex items-start justify-between gap-3 border-b border-[#e4ece9] bg-[#f8fbf9] px-4 py-3 sm:px-5">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#deeee8] text-[#267d77]"><Building2 className="h-4 w-4" /></span>
                    <div className="min-w-0">
                      <p className="break-words text-sm font-semibold text-[#2e4648]" data-testid={`text-profile-partner-name-${partner.id}`}>{partner.partnerName}</p>
                      <p className="mt-0.5 break-all font-mono text-[10px] tracking-wide text-[#718481]" data-testid={`text-profile-partner-code-${partner.id}`}>{partner.partnerCode}</p>
                    </div>
                  </div>
                  <span data-testid={`status-profile-partner-${partner.id}`}><StatusTag value={partner.status} /></span>
                </div>
                <div className="space-y-3 px-4 py-3.5 sm:px-5">
                  <div className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
                    <div className="min-w-0"><p className="text-[9px] font-bold uppercase tracking-[.13em] text-[#718481]">Tổ chức</p><p className="mt-1 break-words text-xs font-medium text-[#304649]" data-testid={`text-profile-organization-${partner.id}`}>{organizationName(partner.organizationId)}</p></div>
                    <div className="min-w-0"><p className="text-[9px] font-bold uppercase tracking-[.13em] text-[#718481]">Đầu mối</p><p className="mt-1 break-words text-xs text-[#526c6b]" data-testid={`text-profile-contact-${partner.id}`}>{partner.contactName || "Chưa cập nhật"}</p></div>
                    <div className="min-w-0"><p className="text-[9px] font-bold uppercase tracking-[.13em] text-[#718481]">Email</p><p className="mt-1 break-all text-xs text-[#526c6b]" data-testid={`text-profile-email-${partner.id}`}>{partner.contactEmail || "Chưa cập nhật"}</p></div>
                    <div className="min-w-0"><p className="text-[9px] font-bold uppercase tracking-[.13em] text-[#718481]">Điện thoại</p><p className="mt-1 flex min-w-0 items-start gap-1.5 break-all text-xs text-[#526c6b]" data-testid={`text-profile-phone-${partner.id}`}><Phone className="mt-0.5 h-3 w-3 shrink-0 text-[#78918c]" />{partner.contactPhone || "Chưa cập nhật"}</p></div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#edf1ef] pt-3">
                    <span className="inline-flex items-center gap-1.5 text-[10px] text-[#778986]"><UsersRound className="h-3.5 w-3.5" />Dữ liệu theo phạm vi được phân công</span>
                    {editable && <ActionButton kind="secondary" onClick={() => openEdit(partner)} testId={`button-edit-partner-profile-${partner.id}`}><Pencil className="h-3.5 w-3.5" />Sửa hồ sơ</ActionButton>}
                  </div>
                </div>
              </Panel>
            );
          })}
        </div>
      ) : (
        <Panel className="p-8 text-center"><p className="font-semibold text-[#334b4d]">Chưa có hồ sơ đối tác trong phạm vi</p><p className="mt-1 text-xs text-[#7b8e8c]">Hãy nhờ Super Admin gán tài khoản vào một đối tác hoặc tổ chức.</p></Panel>
      )}
      {isPartner && partners.map((partner) => <div key={`rights-${partner.id}`} className="mt-4"><PartnerServiceRights partnerId={partner.id} /><PartnerRightsReviewPanel partnerId={partner.id} /></div>)}
      {isPartner && partners.map((partner) => <FranchisePartnerSection key={partner.id} partnerId={partner.id} />)}

      {editing && (
        <Dialog title="Cập nhật hồ sơ đối tác" onClose={() => setEditing(null)}>
          <form noValidate onSubmit={save} className="space-y-4">
            <FormField label="Tên đối tác"><input value={partnerName} onChange={(event) => setPartnerName(event.target.value)} required minLength={2} maxLength={200} className={textInputClass()} data-testid="input-profile-partner-name" /></FormField>
            <FormField label="Người liên hệ"><input value={contactName} onChange={(event) => setContactName(event.target.value)} maxLength={200} className={textInputClass()} data-testid="input-profile-contact-name" /></FormField>
            <FormField label="Email liên hệ"><input type="email" value={contactEmail} onChange={(event) => setContactEmail(event.target.value)} maxLength={320} className={textInputClass()} data-testid="input-profile-contact-email" /></FormField>
            <FormField label="Số điện thoại"><input value={contactPhone} onChange={(event) => setContactPhone(event.target.value)} maxLength={40} className={textInputClass()} data-testid="input-profile-contact-phone" /></FormField>
            <div className="rounded-lg border border-[#dce7e5] bg-[#f7faf8] p-3 text-xs leading-5 text-[#718481]">Tài khoản đối tác không thể đổi mã, tổ chức hoặc trạng thái của mình. Các thay đổi khác vẫn được kiểm tra lại ở máy chủ.</div>
            <div className="flex justify-end gap-2"><ActionButton kind="secondary" onClick={() => setEditing(null)}>Hủy</ActionButton><ActionButton type="submit" disabled={update.isPending} testId="button-save-partner-profile"><SubmitLabel pending={update.isPending}>Lưu hồ sơ</SubmitLabel></ActionButton></div>
          </form>
        </Dialog>
      )}
    </Module>
  );
}

export default PartnerProfilePage;
