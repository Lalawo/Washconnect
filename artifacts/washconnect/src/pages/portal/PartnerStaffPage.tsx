import { useState } from "react";
import { Link } from "wouter";
import { Search, UsersRound } from "lucide-react";
import { getListLocationsQueryKey, getListTenancyStaffQueryKey, useListLocations, useListTenancyStaff } from "@workspace/api-client-react";
import { Module, PageHeading, Panel, QueryState, roleLabel, scopeLabel, StatusTag, textInputClass } from "@/components/portal/PortalPrimitives";

export default function PartnerStaffPage() {
  const [search, setSearch] = useState("");
  const [locationId, setLocationId] = useState("");
  const params = locationId ? { locationId } : {};
  const query = useListTenancyStaff(params, { query: { queryKey: getListTenancyStaffQueryKey(params) } });
  const locations = useListLocations({ query: { queryKey: getListLocationsQueryKey() } });
  const words = search.trim().toLowerCase();
  const staff = (query.data ?? []).filter((member) => `${member.name} ${member.email} ${member.roles.map((role) => roleLabel(role.code)).join(" ")}`.toLowerCase().includes(words));
  return <Module>
    <PageHeading eyebrow="Trạm của tôi" title="Nhân sự" description="Những người đang có quyền trong phạm vi của bạn. Phân công nhân viên cho từng trạm trong mục Cài đặt trạm." action={<Link href="/location-setup?tab=staff" className="inline-flex min-h-9 items-center rounded-lg border border-[#cbdad7] bg-[#f9fcfa] px-3.5 text-xs font-semibold text-[#31575a] hover:bg-[#eff7f4]">Phân công tại trạm</Link>} />
    <Panel className="overflow-hidden">
      <div className="grid gap-3 border-b border-[#e4ece9] p-4 sm:grid-cols-2 sm:px-5">
        <label className="relative"><Search className="absolute left-3 top-2.5 h-4 w-4 text-[#8ba09d]" /><input value={search} onChange={(event) => setSearch(event.target.value)} className={`${textInputClass()} pl-9`} placeholder="Tìm tên, email, vai trò" aria-label="Tìm nhân sự" data-testid="input-search-staff" /></label>
        <select value={locationId} onChange={(event) => setLocationId(event.target.value)} className={textInputClass()} aria-label="Lọc theo trạm" data-testid="select-staff-location"><option value="">Tất cả nhân sự trong phạm vi</option>{(locations.data ?? []).map((location) => <option key={location.id} value={location.id}>{location.locationName}</option>)}</select>
      </div>
      {query.isLoading || query.isError ? <QueryState loading={query.isLoading} error={query.error} onRetry={() => void query.refetch()} />
        : !staff.length ? <QueryState loading={false} onRetry={() => void query.refetch()} empty emptyTitle={words || locationId ? "Không có nhân sự phù hợp" : "Chưa có nhân sự nào được phân quyền"} />
          : <div className="divide-y divide-[#edf1ef]">{staff.map((member) => <article key={member.userId} className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5" data-testid={`staff-${member.userId}`}>
            <div className="flex min-w-0 items-start gap-3"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#eaf3f0] text-[#377d76]"><UsersRound className="h-5 w-5" /></span><div className="min-w-0"><p className="truncate text-sm font-semibold text-[#2e4648]">{member.name}</p><p className="truncate text-xs text-[#7c8e8b]">{member.email}</p><p className="mt-1.5 text-xs text-[#4c6462]">{member.roles.map((role) => roleLabel(role.code)).join(", ")}</p></div></div>
            <div className="flex flex-wrap items-center gap-1.5 sm:max-w-md sm:justify-end">{member.scopes.map((scope) => <span key={scope.id} className="rounded-md border border-[#e2eae7] px-2 py-1 text-[11px] text-[#6b807d]">{scopeLabel(scope.scopeType)}: {scope.scopeName ?? "đã xóa"} · {scopeLabel(scope.accessLevel)}</span>)}<StatusTag value={member.status} /></div>
          </article>)}</div>}
    </Panel>
  </Module>;
}
