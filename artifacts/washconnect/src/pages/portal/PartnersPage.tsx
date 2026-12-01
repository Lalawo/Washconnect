import { useEffect, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useLocation, useSearch } from "wouter";
import { ArrowUpRight, Pencil, Plus, Search } from "lucide-react";
import {
  getListOrganizationsQueryKey,
  getListPartnersQueryKey,
  useCreatePartner,
  useListOrganizations,
  useListPartners,
  useUpdatePartner,
  type Partner,
  type PortalAuthContext,
} from "@workspace/api-client-react";
import { ActionButton, Dialog, errorText, Feedback, FormField, Module, PageHeading, Panel, QueryState, StatusTag, SubmitLabel, formatDate, isSuperAdmin, textInputClass, useNotice, usePortalAuth } from "@/components/portal/PortalPrimitives";
import { FranchisePartnerSection } from "./FranchisePartnerSection";

export function PartnersPage({ authContext }: { authContext?: PortalAuthContext }) {
  const client = useQueryClient();
  const [, setLocation] = useLocation();
  const routeSearch = useSearch();
  const routeParams = new URLSearchParams(routeSearch);
  const view = routeParams.get("view");
  const requestedPartnerId = routeParams.get("partnerId") ?? "";
  const franchiseMode = view === "agreements" || view === "territories";
  const { auth, query: authQuery } = usePortalAuth(authContext);
  const admin = isSuperAdmin(auth);
  const partnersQuery = useListPartners({ query: { queryKey: getListPartnersQueryKey(), enabled: admin } });
  const organizationsQuery = useListOrganizations({ query: { queryKey: getListOrganizationsQueryKey(), enabled: admin } });
  const create = useCreatePartner();
  const update = useUpdatePartner();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Partner | null>(null);
  const [organizationId, setOrganizationId] = useState("");
  const [partnerName, setPartnerName] = useState("");
  const [partnerCode, setPartnerCode] = useState("");
  const [partnerTaxCode, setPartnerTaxCode] = useState("");
  const [editOrganizationId, setEditOrganizationId] = useState("");
  const [editPartnerName, setEditPartnerName] = useState("");
  const [editPartnerTaxCode, setEditPartnerTaxCode] = useState("");
  const [editContactName, setEditContactName] = useState("");
  const [editContactEmail, setEditContactEmail] = useState("");
  const [editContactPhone, setEditContactPhone] = useState("");
  const [editStatus, setEditStatus] = useState("active");
  const [franchisePartnerId, setFranchisePartnerId] = useState(requestedPartnerId);
  const [search, setSearch] = useState("");
  const { notice, setNotice } = useNotice();
  const organizations = organizationsQuery.data ?? [];
  const partners = (partnersQuery.data ?? []).filter((partner) => `${partner.partnerName} ${partner.partnerCode} ${partner.taxCode ?? ""}`.toLowerCase().includes(search.toLowerCase()));
  const allPartners = partnersQuery.data ?? [];
  const organizationName = (id: string) => organizations.find((organization) => organization.id === id)?.organizationName ?? "Không có thông tin tổ chức";
  const closeCreate = () => {
    setOpen(false);
    if (!routeParams.has("create")) return;
    const next = new URLSearchParams(routeSearch);
    next.delete("create");
    setLocation(`/partners${next.size ? `?${next.toString()}` : ""}`, { replace: true });
  };

  useEffect(() => {
    if (!franchiseMode || !allPartners.length) return;
    const nextPartnerId = allPartners.some((partner) => partner.id === requestedPartnerId)
      ? requestedPartnerId
      : allPartners[0].id;
    setFranchisePartnerId((current) => current === nextPartnerId ? current : nextPartnerId);
  }, [allPartners, franchiseMode, requestedPartnerId]);

  useEffect(() => {
    if (routeParams.get("create") !== "1" || !admin) return;
    setNotice({ message: "" });
    setOpen(true);
    const next = new URLSearchParams(routeSearch);
    next.delete("create");
    setLocation(`/partners${next.size ? `?${next.toString()}` : ""}`, { replace: true });
  }, [admin, routeSearch, setLocation]);

  const chooseFranchisePartner = (partnerId: string) => {
    setFranchisePartnerId(partnerId);
    const next = new URLSearchParams(routeSearch);
    if (partnerId) next.set("partnerId", partnerId);
    else next.delete("partnerId");
    const query = next.toString();
    setLocation(`/partners${query ? `?${query}` : ""}`, { replace: true });
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleanName = partnerName.trim();
    const cleanCode = partnerCode.trim();
    if (!organizationId || cleanName.length < 2 || cleanCode.length < 2) {
      setNotice({ message: "Hãy chọn tổ chức và nhập mã, tên đối tác có ít nhất 2 ký tự.", error: true });
      return;
    }
    create.mutate({ data: {
      organizationId,
      partnerCode: cleanCode,
      partnerName: cleanName,
      ...(partnerTaxCode.trim() ? { taxCode: partnerTaxCode.trim() } : {}),
    } }, {
      onSuccess: () => {
        void client.invalidateQueries({ queryKey: getListPartnersQueryKey() });
        setNotice({ message: "Đã tạo đối tác." });
        closeCreate(); setPartnerName(""); setPartnerCode(""); setPartnerTaxCode(""); setOrganizationId("");
      },
      onError: (error) => setNotice({ message: `Không thể tạo đối tác. ${errorText(error)}`, error: true }),
    });
  };

  const openEdit = (partner: Partner) => {
    setNotice({ message: "" });
    setEditing(partner);
    setEditOrganizationId(partner.organizationId);
    setEditPartnerName(partner.partnerName);
    setEditPartnerTaxCode(partner.taxCode ?? "");
    setEditContactName(partner.contactName);
    setEditContactEmail(partner.contactEmail);
    setEditContactPhone(partner.contactPhone);
    setEditStatus(partner.status);
  };

  const saveEdit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editing || !editOrganizationId || editPartnerName.trim().length < 2) {
      setNotice({ message: "Hãy chọn tổ chức và nhập tên đối tác hợp lệ.", error: true });
      return;
    }
    update.mutate(
      {
        id: editing.id,
        data: {
          organizationId: editOrganizationId,
          partnerName: editPartnerName.trim(),
          taxCode: editPartnerTaxCode.trim() || null,
          contactName: editContactName.trim(),
          contactEmail: editContactEmail.trim(),
          contactPhone: editContactPhone.trim(),
          status: editStatus as "active" | "suspended",
        },
      },
      {
        onSuccess: () => {
          void client.invalidateQueries({ queryKey: getListPartnersQueryKey() });
          setEditing(null);
          setNotice({ message: "Đã cập nhật hồ sơ đối tác." });
        },
        onError: (error) => setNotice({ message: `Không thể cập nhật đối tác. ${errorText(error)}`, error: true }),
      },
    );
  };

  return <Module>
    <PageHeading eyebrow="Quản trị mạng lưới / danh mục" title={view === "agreements" ? "Hợp đồng nhượng quyền" : view === "territories" ? "Phân công địa bàn" : "Đối tác"} description={view === "agreements" ? "Xem hồ sơ hợp đồng, cam kết phát triển và lịch sử thay đổi theo từng đối tác." : view === "territories" ? "Quản lý phạm vi tỉnh, huyện, xã và kiểm tra xung đột địa bàn trước khi lưu." : "Các đơn vị đối tác chịu trách nhiệm vận hành những địa điểm được phân công."} action={admin ? <ActionButton onClick={() => { setNotice({ message: "" }); setOpen(true); }} testId="button-create-partner"><Plus className="h-4 w-4" />Thêm đối tác</ActionButton> : undefined} />
    {notice.message && <div className="mb-4"><Feedback message={notice.message} error={notice.error} /></div>}
    {!admin ? <Panel className="p-8 text-center"><p className="text-sm font-semibold text-[#334b4d]">{authQuery.isLoading ? "Đang kiểm tra quyền truy cập…" : "Bạn không có quyền quản trị đối tác"}</p><p className="mt-1 text-xs text-[#7b8e8c]">Danh mục này chỉ dành cho Quản trị viên cấp cao.</p></Panel> : franchiseMode ? (
      <div className="space-y-4">
        <Panel className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0"><h2 className="text-sm font-semibold text-[#2c4547]">Hồ sơ đối tác cần rà soát</h2><p className="mt-1 text-xs leading-5 text-[#82918f]">Chọn đối tác để xem hợp đồng và quyền địa bàn đã ghi nhận trên dữ liệu hệ thống.</p></div>
          <label className="w-full sm:max-w-sm"><span className="mb-1 block text-[10px] font-semibold text-[#59736f]">Đối tác</span><select value={franchisePartnerId} onChange={(event) => chooseFranchisePartner(event.target.value)} className={textInputClass()} aria-label="Chọn đối tác cho hồ sơ nhượng quyền" data-testid="select-franchise-partner">{allPartners.map((partner) => <option key={partner.id} value={partner.id}>{partner.partnerName} · {partner.partnerCode}</option>)}</select></label>
        </Panel>
        {partnersQuery.isLoading ? <Panel><QueryState loading onRetry={() => void partnersQuery.refetch()} /></Panel>
          : partnersQuery.isError ? <Panel><QueryState loading={false} error={partnersQuery.error} onRetry={() => void partnersQuery.refetch()} /></Panel>
            : franchisePartnerId ? <FranchisePartnerSection partnerId={franchisePartnerId} admin />
              : <Panel><QueryState loading={false} onRetry={() => void partnersQuery.refetch()} empty emptyTitle="Chưa có đối tác để quản lý nhượng quyền" /></Panel>}
      </div>
    ) : (
      <Panel className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-[#e4ece9] px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5"><div><h2 className="font-semibold text-[#2c4547]">Danh mục đối tác</h2><p className="mt-1 text-xs text-[#82918f]">Liên kết giữa đối tác và tổ chức</p></div><label className="relative w-full sm:max-w-xs"><Search className="absolute left-3 top-2.5 h-4 w-4 text-[#8ba09d]" /><input value={search} onChange={(event) => setSearch(event.target.value)} className={`${textInputClass()} pl-9`} placeholder="Tìm đối tác" aria-label="Tìm đối tác" data-testid="input-search-partners" /></label></div>
        {partnersQuery.isLoading || organizationsQuery.isLoading ? (
          <QueryState loading onRetry={() => { void partnersQuery.refetch(); void organizationsQuery.refetch(); }} />
        ) : partnersQuery.isError ? (
          <QueryState loading={false} error={partnersQuery.error} onRetry={() => void partnersQuery.refetch()} />
        ) : organizationsQuery.isError ? (
          <QueryState loading={false} error={organizationsQuery.error} onRetry={() => void organizationsQuery.refetch()} />
        ) : partners.length ? (
          <>
            <div className="divide-y divide-[#edf1ef] md:hidden" data-testid="partners-mobile-list">
              {partners.map((partner) => (
                <article key={partner.id} className="px-4 py-3.5 transition-colors hover:bg-[#f8fbf9]" data-testid={`partner-mobile-row-${partner.id}`}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <Link href={`/partners/${partner.id}`} className="group inline-flex max-w-full items-center gap-1 text-left text-sm font-semibold text-[#2e4648] hover:text-[#176c70]" data-testid={`link-partner-360-mobile-${partner.id}`}>
                        <span className="break-all" data-testid={`text-partner-name-mobile-${partner.id}`}>{partner.partnerName}</span>
                        <ArrowUpRight className="h-3 w-3 shrink-0 opacity-60 transition-opacity group-hover:opacity-100" />
                      </Link>
                      <p className="mt-0.5 break-all font-mono text-[10px] tracking-wide text-[#718481]" data-testid={`text-partner-code-mobile-${partner.id}`}>{partner.partnerCode}</p>
                      <p className="mt-1 break-all text-[10px] text-[#718481]" data-testid={`text-partner-tax-code-mobile-${partner.id}`}>MST: {partner.taxCode || "Chưa cập nhật"}</p>
                    </div>
                    <span data-testid={`status-partner-mobile-${partner.id}`}><StatusTag value={partner.status} /></span>
                  </div>
                  <p className="mt-2 break-words text-xs font-medium text-[#526c6b]" data-testid={`text-partner-organization-mobile-${partner.id}`}>{organizationName(partner.organizationId)}</p>
                  <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-[10px] text-[#718481]">
                    <p className="break-words" data-testid={`text-partner-contact-mobile-${partner.id}`}>Đầu mối: {partner.contactName || "Chưa cập nhật"}</p>
                    <p className="break-all" data-testid={`text-partner-email-mobile-${partner.id}`}>Email: {partner.contactEmail || "Chưa cập nhật"}</p>
                    <p className="break-all" data-testid={`text-partner-phone-mobile-${partner.id}`}>Điện thoại: {partner.contactPhone || "Chưa cập nhật"}</p>
                    <p data-testid={`text-partner-created-mobile-${partner.id}`}>Tạo ngày: {formatDate(partner.createdAt)}</p>
                  </div>
                  <div className="mt-2.5 flex items-center gap-1 border-t border-[#edf1ef] pt-2">
                    <Link href={`/partners/${partner.id}`} className="inline-flex min-h-9 items-center gap-1 rounded-md px-2.5 text-xs font-semibold text-[#477b77] transition-colors hover:bg-[#eef6f3]" data-testid={`link-view-partner-360-mobile-${partner.id}`}>
                      Mở 360° <ArrowUpRight className="h-3.5 w-3.5" />
                    </Link>
                    <button type="button" onClick={() => openEdit(partner)} className="inline-flex min-h-9 items-center gap-1.5 rounded-md px-2.5 text-xs font-semibold text-[#477b77] transition-colors hover:bg-[#eef6f3]" data-testid={`button-edit-partner-mobile-${partner.id}`}>
                      <Pencil className="h-3.5 w-3.5" />Sửa
                    </button>
                  </div>
                </article>
              ))}
            </div>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[900px] text-left">
                <thead><tr className="bg-[#f2f7f5] text-[10px] uppercase tracking-[.14em] text-[#718481]"><th className="px-5 py-3 font-bold">Đối tác</th><th className="px-5 py-3 font-bold">Tổ chức</th><th className="px-5 py-3 font-bold">Mã đối tác</th><th className="px-5 py-3 font-bold">Mã số thuế</th><th className="px-5 py-3 font-bold">Trạng thái</th><th className="px-5 py-3 font-bold">Ngày tạo</th><th className="px-5 py-3" /></tr></thead>
                <tbody className="divide-y divide-[#edf1ef]">
                  {partners.map((partner) => (
                    <tr key={partner.id} data-testid={`partner-row-${partner.id}`}>
                      <td className="px-5 py-4">
                        <Link href={`/partners/${partner.id}`} className="group inline-flex items-center gap-1 text-left font-semibold text-[#2e4648] hover:text-[#176c70]" data-testid={`link-partner-360-${partner.id}`}>
                          <span className="break-all" data-testid={`text-partner-name-${partner.id}`}>{partner.partnerName}</span><ArrowUpRight className="h-3.5 w-3.5 shrink-0 opacity-0 transition-opacity group-hover:opacity-100" />
                        </Link>
                        <p className="mt-1 break-all text-xs text-[#718481]">{partner.contactName || partner.contactEmail || "Chưa có đầu mối liên hệ"}</p>
                      </td>
                      <td className="break-words px-5 py-4 text-sm text-[#526c6b]">{organizationName(partner.organizationId)}</td>
                      <td className="break-all px-5 py-4 font-mono text-xs text-[#607674]">{partner.partnerCode}</td>
                      <td className="break-all px-5 py-4 font-mono text-xs text-[#607674]">{partner.taxCode || "Chưa cập nhật"}</td>
                      <td className="px-5 py-4"><StatusTag value={partner.status} /></td>
                      <td className="px-5 py-4 text-xs text-[#718481]">{formatDate(partner.createdAt)}</td>
                      <td className="px-5 py-4 text-right">
                        <div className="inline-flex items-center gap-1">
                          <Link href={`/partners/${partner.id}`} className="inline-flex min-h-9 items-center gap-1 rounded-md px-2.5 py-2 text-xs font-semibold text-[#477b77] transition-colors hover:bg-[#eef6f3]" data-testid={`link-view-partner-360-${partner.id}`}>360°<ArrowUpRight className="h-3.5 w-3.5" /></Link>
                          <button type="button" onClick={() => openEdit(partner)} className="inline-flex min-h-9 items-center gap-1.5 rounded-md px-2.5 py-2 text-xs font-semibold text-[#477b77] transition-colors hover:bg-[#eef6f3]" data-testid={`button-edit-partner-${partner.id}`}><Pencil className="h-3.5 w-3.5" />Sửa</button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : <QueryState loading={false} onRetry={() => void partnersQuery.refetch()} empty emptyTitle={search ? "Không tìm thấy đối tác phù hợp" : "Chưa có đối tác"} />}
      </Panel>
    )}
    {open && <Dialog title="Tạo đối tác" onClose={closeCreate}><form noValidate onSubmit={submit} className="space-y-4">
      <p className="text-sm leading-6 text-[#718381]">Đặt đối tác thuộc một tổ chức hiện có. Việc phân công địa điểm được quản lý trong danh mục địa điểm.</p>
      <FormField label="Tổ chức cấp trên"><select value={organizationId} onChange={(event) => setOrganizationId(event.target.value)} required className={textInputClass()} data-testid="select-partner-organization"><option value="">Chọn tổ chức</option>{organizations.map((organization) => <option key={organization.id} value={organization.id}>{organization.organizationName} · {organization.organizationCode}</option>)}</select></FormField>
      <FormField label="Tên đối tác"><input value={partnerName} onChange={(event) => setPartnerName(event.target.value)} required minLength={2} maxLength={200} className={textInputClass()} placeholder="Tên pháp lý hoặc tên vận hành" data-testid="input-partner-name" /></FormField>
      <FormField label="Mã đối tác"><input value={partnerCode} onChange={(event) => setPartnerCode(event.target.value)} required minLength={2} maxLength={50} className={`${textInputClass()} font-mono uppercase`} placeholder="MA-DOI-TAC" data-testid="input-partner-code" /></FormField>
      <FormField label="Mã số thuế pháp nhân"><input inputMode="numeric" pattern="[0-9]{10}" maxLength={10} value={partnerTaxCode} onChange={(event) => setPartnerTaxCode(event.target.value.replace(/\D/g, ""))} className={`${textInputClass()} font-mono`} placeholder="10 chữ số" data-testid="input-partner-tax-code" /><span className="mt-1 block text-[11px] text-[#82918f]">Nhập mã số thuế doanh nghiệp đã đối chiếu nguồn công khai.</span></FormField>
      {organizationsQuery.isError && <Feedback message="Không thể tải danh sách tổ chức. Hãy thử lại trước khi tạo đối tác." error />}
      {notice.message && <Feedback message={notice.message} error={notice.error} />}
      <div className="flex justify-end gap-2 pt-2"><ActionButton kind="secondary" onClick={closeCreate}>Hủy</ActionButton><ActionButton type="submit" disabled={create.isPending || !organizations.length} testId="button-submit-partner"><SubmitLabel pending={create.isPending}>Tạo đối tác</SubmitLabel></ActionButton></div>
    </form></Dialog>}
    {editing && <Dialog title="Cập nhật hồ sơ đối tác" onClose={() => setEditing(null)}><form noValidate onSubmit={saveEdit} className="space-y-4">
      <div className="rounded-lg bg-[#f2f7f5] px-3 py-2 font-mono text-xs text-[#718481]">{editing.partnerCode}</div>
      <FormField label="Tổ chức cấp trên"><select value={editOrganizationId} onChange={(event) => setEditOrganizationId(event.target.value)} required className={textInputClass()} data-testid="select-edit-partner-organization"><option value="">Chọn tổ chức</option>{organizations.map((organization) => <option key={organization.id} value={organization.id}>{organization.organizationName} · {organization.organizationCode}</option>)}</select></FormField>
      <FormField label="Tên đối tác"><input value={editPartnerName} onChange={(event) => setEditPartnerName(event.target.value)} required minLength={2} maxLength={200} className={textInputClass()} data-testid="input-edit-partner-name" /></FormField>
      <FormField label="Mã số thuế pháp nhân"><input inputMode="numeric" pattern="[0-9]{10}" maxLength={10} value={editPartnerTaxCode} onChange={(event) => setEditPartnerTaxCode(event.target.value.replace(/\D/g, ""))} className={`${textInputClass()} font-mono`} placeholder="10 chữ số" data-testid="input-edit-partner-tax-code" /><span className="mt-1 block text-[11px] text-[#82918f]">Mỗi mã số thuế chỉ gắn với một hồ sơ đối tác.</span></FormField>
      <div className="grid gap-3 sm:grid-cols-2"><FormField label="Người liên hệ"><input value={editContactName} onChange={(event) => setEditContactName(event.target.value)} maxLength={200} className={textInputClass()} data-testid="input-edit-partner-contact-name" /></FormField><FormField label="Số điện thoại"><input value={editContactPhone} onChange={(event) => setEditContactPhone(event.target.value)} maxLength={40} className={textInputClass()} data-testid="input-edit-partner-contact-phone" /></FormField></div>
      <FormField label="Email liên hệ"><input type="email" value={editContactEmail} onChange={(event) => setEditContactEmail(event.target.value)} maxLength={320} className={textInputClass()} data-testid="input-edit-partner-contact-email" /></FormField>
      <FormField label="Trạng thái"><select value={editStatus} onChange={(event) => setEditStatus(event.target.value)} className={textInputClass()} data-testid="select-edit-partner-status"><option value="active">Đang hoạt động</option><option value="suspended">Tạm ngưng</option></select></FormField>
      {notice.message && <Feedback message={notice.message} error={notice.error} />}
      <div className="flex justify-end gap-2"><ActionButton kind="secondary" onClick={() => setEditing(null)}>Hủy</ActionButton><ActionButton type="submit" disabled={update.isPending} testId="button-save-partner"><SubmitLabel pending={update.isPending}>Lưu thay đổi</SubmitLabel></ActionButton></div>
    </form></Dialog>}
  </Module>;
}

export default PartnersPage;
