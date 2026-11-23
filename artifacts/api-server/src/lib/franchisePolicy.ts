export type FranchiseApplicationStatus =
  | "draft"
  | "submitted"
  | "needs_information"
  | "approved"
  | "rejected";

export type FranchiseTerritoryScope = {
  scopeLevel: "province" | "district" | "ward";
  provinceId: string;
  districtId: string | null;
  wardId: string | null;
};

const applicationTransitions: Record<FranchiseApplicationStatus, FranchiseApplicationStatus[]> = {
  draft: ["submitted"],
  submitted: ["needs_information", "approved", "rejected"],
  needs_information: ["submitted", "rejected"],
  approved: [],
  rejected: ["submitted"],
};

export function canTransitionFranchiseApplication(
  current: FranchiseApplicationStatus,
  next: FranchiseApplicationStatus,
) {
  return applicationTransitions[current]?.includes(next) ?? false;
}

export function isValidCalendarDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function isValidFranchiseDateRange(from: string, to: string | null) {
  return isValidCalendarDate(from) &&
    (to === null || (isValidCalendarDate(to) && to >= from));
}

export function franchiseDateRangesOverlap(
  left: { effectiveFrom: string; effectiveTo: string | null },
  right: { effectiveFrom: string; effectiveTo: string | null },
) {
  return (left.effectiveTo === null || left.effectiveTo >= right.effectiveFrom) &&
    (right.effectiveTo === null || right.effectiveTo >= left.effectiveFrom);
}

export function franchiseTerritoriesOverlap(left: FranchiseTerritoryScope, right: FranchiseTerritoryScope) {
  if (left.provinceId !== right.provinceId) return false;
  if (left.scopeLevel === "province" || right.scopeLevel === "province") return true;
  if (left.districtId !== right.districtId) return false;
  if (left.scopeLevel === "district" || right.scopeLevel === "district") return true;
  return left.wardId === right.wardId;
}

export function territoryConflictIsExclusive(leftMode: string, rightMode: string) {
  return leftMode === "exclusive" || rightMode === "exclusive";
}
