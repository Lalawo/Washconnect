import {
  getListBrandsQueryKey,
  getListLocationsQueryKey,
  getListOrganizationsQueryKey,
  getListPartnersQueryKey,
  useListBrands,
  useListLocations,
  useListOrganizations,
  useListPartners,
  type PortalRole,
} from "@workspace/api-client-react";
import { Feedback, FormField, roleLabel, scopeLabel, textInputClass } from "./PortalPrimitives";

export type ScopeType = "PLATFORM" | "ORGANIZATION" | "PARTNER" | "BRAND" | "LOCATION";
export type AccessLevel = "VIEW" | "MANAGE" | "ADMIN";
export type AccessChoice = { roleCode: string; scopeType: ScopeType; scopeId: string; accessLevel: AccessLevel };

export const accessLevels: AccessLevel[] = ["VIEW", "MANAGE", "ADMIN"];

export function defaultAccess(roles: PortalRole[] | undefined): AccessChoice {
  const role = roles?.find((item) => item.scopeType === "PARTNER") ?? roles?.[0];
  return { roleCode: role?.code ?? "", scopeType: (role?.scopeType as ScopeType) ?? "PARTNER", scopeId: "", accessLevel: "VIEW" };
}

export function accessIsComplete(choice: AccessChoice) {
  return Boolean(choice.roleCode && (choice.scopeType === "PLATFORM" || choice.scopeId));
}

/** Role, level and the record the role applies to. The role decides the kind of scope. */
export function AccessFields({ roles, value, onChange }: { roles: PortalRole[]; value: AccessChoice; onChange: (value: AccessChoice) => void }) {
  const { scopeType } = value;
  const organizations = useListOrganizations({ query: { queryKey: getListOrganizationsQueryKey(), enabled: scopeType === "ORGANIZATION" } });
  const partners = useListPartners({ query: { queryKey: getListPartnersQueryKey(), enabled: scopeType === "PARTNER" } });
  const brands = useListBrands({ query: { queryKey: getListBrandsQueryKey(), enabled: scopeType === "BRAND" } });
  const locations = useListLocations({ query: { queryKey: getListLocationsQueryKey(), enabled: scopeType === "LOCATION" } });
  const source = { ORGANIZATION: organizations, PARTNER: partners, BRAND: brands, LOCATION: locations, PLATFORM: undefined }[scopeType];
  const options = scopeType === "ORGANIZATION" ? (organizations.data ?? []).map((item) => ({ id: item.id, label: `${item.organizationName} · ${item.organizationCode}` }))
    : scopeType === "PARTNER" ? (partners.data ?? []).map((item) => ({ id: item.id, label: `${item.partnerName} · ${item.partnerCode}` }))
      : scopeType === "BRAND" ? (brands.data ?? []).map((item) => ({ id: item.id, label: `${item.brandName} · ${item.brandCode}` }))
        : scopeType === "LOCATION" ? (locations.data ?? []).map((item) => ({ id: item.id, label: `${item.locationName} · ${item.locationCode}` }))
          : [];
  return <>
    <FormField label="Vai trò"><select value={value.roleCode} onChange={(event) => {
      const role = roles.find((item) => item.code === event.target.value);
      onChange({ ...value, roleCode: event.target.value, scopeType: (role?.scopeType as ScopeType) ?? "PARTNER", scopeId: "", ...(role?.scopeType === "PLATFORM" ? { accessLevel: "ADMIN" as const } : {}) });
    }} required className={textInputClass()} data-testid="select-access-role"><option value="">Chọn vai trò</option>{roles.map((role) => <option key={role.code} value={role.code}>{roleLabel(role.code)}</option>)}</select></FormField>
    <FormField label="Cấp quyền" hint="Chỉ xem: đọc. Quản lý: đọc và cập nhật. Quản trị: toàn quyền trong phạm vi."><select value={value.accessLevel} onChange={(event) => onChange({ ...value, accessLevel: event.target.value as AccessLevel })} className={textInputClass()} data-testid="select-access-level">{accessLevels.map((level) => <option key={level} value={level}>{scopeLabel(level)}</option>)}</select></FormField>
    {scopeType !== "PLATFORM" && value.roleCode && <FormField label={`${scopeLabel(scopeType)} áp dụng`} hint="Người dùng chỉ thấy dữ liệu của đối tượng này và các trạm thuộc đối tượng này."><select value={value.scopeId} onChange={(event) => onChange({ ...value, scopeId: event.target.value })} required className={textInputClass()} data-testid="select-access-scope-id"><option value="">{source?.isLoading ? "Đang tải danh sách…" : "Chọn đối tượng"}</option>{options.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}</select></FormField>}
    {source?.isError && <Feedback message="Không tải được danh sách. Hãy tải lại trang trước khi tiếp tục." error />}
  </>;
}
