import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Plus, Search } from "lucide-react";
import {
  getListOrganizationsQueryKey,
  getListPartnersQueryKey,
  useCreatePartner,
  useListOrganizations,
  useListPartners,
  type PortalAuthContext,
} from "@workspace/api-client-react";
import { ActionButton, Dialog, errorText, Feedback, FormField, Module, PageHeading, Panel, QueryState, StatusTag, SubmitLabel, formatDate, isSuperAdmin, textInputClass, useNotice, usePortalAuth } from "@/components/portal/PortalPrimitives";

export function PartnersPage({ authContext }: { authContext?: PortalAuthContext }) {
  const client = useQueryClient();
  const { auth, query: authQuery } = usePortalAuth(authContext);
  const admin = isSuperAdmin(auth);
  const partnersQuery = useListPartners({ query: { queryKey: getListPartnersQueryKey(), enabled: admin } });
  const organizationsQuery = useListOrganizations({ query: { queryKey: getListOrganizationsQueryKey(), enabled: admin } });
  const create = useCreatePartner();
  const [open, setOpen] = useState(false);
  const [organizationId, setOrganizationId] = useState("");
  const [partnerName, setPartnerName] = useState("");
  const [partnerCode, setPartnerCode] = useState("");
  const [search, setSearch] = useState("");
  const { notice, setNotice } = useNotice();
  const organizations = organizationsQuery.data ?? [];
  const partners = (partnersQuery.data ?? []).filter((partner) => `${partner.partnerName} ${partner.partnerCode}`.toLowerCase().includes(search.toLowerCase()));
  const organizationName = (id: string) => organizations.find((organization) => organization.id === id)?.organizationName ?? "Không có thông tin tổ chức";

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleanName = partnerName.trim();
    const cleanCode = partnerCode.trim();
    if (!organizationId || cleanName.length < 2 || cleanCode.length < 2) {
      setNotice({ message: "Hãy chọn tổ chức và nhập mã, tên đối tác có ít nhất 2 ký tự.", error: true });
      return;
    }
    create.mutate({ data: { organizationId, partnerCode: cleanCode, partnerName: cleanName } }, {
      onSuccess: () => {
        void client.invalidateQueries({ queryKey: getListPartnersQueryKey() });
        setNotice({ message: "Đã tạo đối tác." });
        setOpen(false); setPartnerName(""); setPartnerCode(""); setOrganizationId("");
      },
      onError: (error) => setNotice({ message: `Không thể tạo đối tác. ${errorText(error)}`, error: true }),
    });
  };

  return <Module>
    <PageHeading eyebrow="Quản trị mạng lưới / danh mục" title="Đối tác" description="Các đơn vị đối tác chịu trách nhiệm vận hành những địa điểm được phân công." action={admin ? <ActionButton onClick={() => { setNotice({ message: "" }); setOpen(true); }} testId="button-create-partner"><Plus className="h-4 w-4" />Thêm đối tác</ActionButton> : undefined} />
    {notice.message && <div className="mb-4"><Feedback message={notice.message} error={notice.error} /></div>}
    {!admin ? <Panel className="p-8 text-center"><p className="text-sm font-semibold text-[#334b4d]">{authQuery.isLoading ? "Đang kiểm tra quyền truy cập…" : "Bạn không có quyền quản trị đối tác"}</p><p className="mt-1 text-xs text-[#7b8e8c]">Danh mục này chỉ dành cho Quản trị viên cấp cao.</p></Panel> : (
      <Panel className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-[#e4ece9] px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5"><div><h2 className="font-semibold text-[#2c4547]">Danh mục đối tác</h2><p className="mt-1 text-xs text-[#82918f]">Liên kết giữa đối tác và tổ chức</p></div><label className="relative w-full sm:max-w-xs"><Search className="absolute left-3 top-2.5 h-4 w-4 text-[#8ba09d]" /><input value={search} onChange={(event) => setSearch(event.target.value)} className={`${textInputClass()} pl-9`} placeholder="Tìm đối tác" aria-label="Tìm đối tác" data-testid="input-search-partners" /></label></div>
        {partnersQuery.isLoading || organizationsQuery.isLoading ? <QueryState loading onRetry={() => { void partnersQuery.refetch(); void organizationsQuery.refetch(); }} /> : partnersQuery.isError ? <QueryState loading={false} error={partnersQuery.error} onRetry={() => void partnersQuery.refetch()} /> : organizationsQuery.isError ? <QueryState loading={false} error={organizationsQuery.error} onRetry={() => void organizationsQuery.refetch()} /> : partners.length ? <div className="overflow-x-auto"><table className="w-full min-w-[680px] text-left"><thead><tr className="bg-[#f2f7f5] text-[10px] uppercase tracking-[.14em] text-[#718481]"><th className="px-5 py-3 font-bold">Đối tác</th><th className="px-5 py-3 font-bold">Tổ chức</th><th className="px-5 py-3 font-bold">Mã</th><th className="px-5 py-3 font-bold">Trạng thái</th><th className="px-5 py-3 font-bold">Ngày tạo</th></tr></thead><tbody className="divide-y divide-[#edf1ef]">{partners.map((partner) => <tr key={partner.id} data-testid={`partner-row-${partner.id}`}><td className="px-5 py-4"><p className="font-semibold text-[#2e4648]">{partner.partnerName}</p><p className="mt-1 font-mono text-[10px] text-[#9aa8a5]">{partner.id}</p></td><td className="px-5 py-4 text-sm text-[#526c6b]">{organizationName(partner.organizationId)}</td><td className="px-5 py-4 font-mono text-xs text-[#607674]">{partner.partnerCode}</td><td className="px-5 py-4"><StatusTag value={partner.status} /></td><td className="px-5 py-4 text-xs text-[#718481]">{formatDate(partner.createdAt)}</td></tr>)}</tbody></table></div> : <QueryState loading={false} onRetry={() => void partnersQuery.refetch()} empty emptyTitle={search ? "Không tìm thấy đối tác phù hợp" : "Chưa có đối tác"} />}
      </Panel>
    )}
    {open && <Dialog title="Tạo đối tác" onClose={() => setOpen(false)}><form noValidate onSubmit={submit} className="space-y-4">
      <p className="text-sm leading-6 text-[#718381]">Đặt đối tác thuộc một tổ chức hiện có. Việc phân công địa điểm được quản lý trong danh mục địa điểm.</p>
      <FormField label="Tổ chức cấp trên"><select value={organizationId} onChange={(event) => setOrganizationId(event.target.value)} required className={textInputClass()} data-testid="select-partner-organization"><option value="">Chọn tổ chức</option>{organizations.map((organization) => <option key={organization.id} value={organization.id}>{organization.organizationName} · {organization.organizationCode}</option>)}</select></FormField>
      <FormField label="Tên đối tác"><input value={partnerName} onChange={(event) => setPartnerName(event.target.value)} required minLength={2} maxLength={200} className={textInputClass()} placeholder="Tên pháp lý hoặc tên vận hành" data-testid="input-partner-name" /></FormField>
      <FormField label="Mã đối tác"><input value={partnerCode} onChange={(event) => setPartnerCode(event.target.value)} required minLength={2} maxLength={50} className={`${textInputClass()} font-mono uppercase`} placeholder="MA-DOI-TAC" data-testid="input-partner-code" /></FormField>
      {organizationsQuery.isError && <Feedback message="Không thể tải danh sách tổ chức. Hãy thử lại trước khi tạo đối tác." error />}
      {notice.message && <Feedback message={notice.message} error={notice.error} />}
      <div className="flex justify-end gap-2 pt-2"><ActionButton kind="secondary" onClick={() => setOpen(false)}>Hủy</ActionButton><ActionButton type="submit" disabled={create.isPending || !organizations.length} testId="button-submit-partner"><SubmitLabel pending={create.isPending}>Tạo đối tác</SubmitLabel></ActionButton></div>
    </form></Dialog>}
  </Module>;
}

export default PartnersPage;
