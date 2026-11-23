export type FranchiseLocationProposalStatus =
  | "submitted"
  | "needs_information"
  | "approved"
  | "rejected";

export type DevelopmentTerritory = {
  scopeLevel: "province" | "district" | "ward";
  provinceId: string;
  districtId: string | null;
  wardId: string | null;
};

export type ProposedLocationGeography = {
  provinceId: string;
  districtId: string | null;
  wardId: string | null;
};

export function canTransitionFranchiseLocationProposal(
  current: FranchiseLocationProposalStatus,
  next: FranchiseLocationProposalStatus,
  isPlatformAdmin: boolean,
) {
  if (isPlatformAdmin) {
    return current === "submitted" &&
      (next === "needs_information" || next === "approved" || next === "rejected");
  }
  return current === "needs_information" && next === "submitted";
}

export function territoryIncludesProposedLocation(
  territory: DevelopmentTerritory,
  location: ProposedLocationGeography,
) {
  if (territory.provinceId !== location.provinceId) return false;
  if (territory.scopeLevel === "province") return true;
  if (!location.districtId || territory.districtId !== location.districtId) return false;
  if (territory.scopeLevel === "district") return true;
  return Boolean(location.wardId && territory.wardId === location.wardId);
}

export function isValidCalendarDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function isFutureOrToday(value: string, today: string) {
  return isValidCalendarDate(value) && value >= today;
}

export function validMilestonePlan(
  milestones: Array<{ name: string; plannedDate: string }>,
  plannedOpeningDate: string,
) {
  if (!milestones.length || milestones.length > 20) return false;
  const names = milestones.map((milestone) => milestone.name.trim().toLocaleLowerCase());
  return new Set(names).size === names.length &&
    milestones.every((milestone) =>
      milestone.name.trim().length >= 2 &&
      isValidCalendarDate(milestone.plannedDate) &&
      milestone.plannedDate <= plannedOpeningDate,
    );
}
