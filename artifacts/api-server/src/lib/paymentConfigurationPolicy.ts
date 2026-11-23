import type { AccessScope } from "./access-control";

const accessRank: Record<string, number> = { VIEW: 1, MANAGE: 2, ADMIN: 3 };

export function paymentProviderSummary(provider: {
  id: string;
  providerCode: string;
  providerName: string;
  environment: string;
  status: string;
}) {
  return {
    id: provider.id,
    providerCode: provider.providerCode,
    providerName: provider.providerName,
    environment: provider.environment,
    status: provider.status,
  };
}

export function paymentScopeAllows(scope: AccessScope, requireManage: boolean) {
  return (accessRank[scope.accessLevel.toUpperCase()] ?? 0) >= (requireManage ? 2 : 1);
}

export function paymentScopesAllow(
  scopes: AccessScope[],
  matches: (scope: AccessScope) => boolean,
  requireManage: boolean,
) {
  return scopes.some((scope) => matches(scope) && paymentScopeAllows(scope, requireManage));
}

export function evaluateLocationPaymentMethod(input: {
  platformEnabled: boolean;
  partnerEnabled: boolean;
  hasPartner: boolean;
  providerAvailable: boolean;
  siteEnabled: boolean;
}) {
  const canEnable = input.platformEnabled &&
    input.partnerEnabled &&
    input.hasPartner &&
    input.providerAvailable;
  const blockedReason = !input.platformEnabled
    ? "Phương thức đang tạm ngưng ở cấp nền tảng."
    : !input.hasPartner
      ? "Địa điểm chưa được gán cho đối tác."
      : !input.partnerEnabled
        ? "Đối tác chưa được cấp phương thức này."
        : !input.providerAvailable
          ? "Nhà cung cấp được gán không hoạt động hoặc không hỗ trợ phương thức này."
          : null;

  return {
    canEnable,
    enabled: canEnable && input.siteEnabled,
    blockedReason,
  };
}
