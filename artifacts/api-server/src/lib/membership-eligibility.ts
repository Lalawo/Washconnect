export type MembershipCoverage = {
  status: string;
  expiryDate: Date | null;
  coveredVehicleTypes: string[];
  coveredModes: string[];
};

export type MembershipEligibilityError = "inactive" | "vehicle" | "mode";

export function membershipEligibilityError(
  membership: MembershipCoverage,
  vehicleType: string,
  mode: string,
  now = new Date(),
): MembershipEligibilityError | null {
  if (membership.status !== "active" || (membership.expiryDate && membership.expiryDate <= now)) {
    return "inactive";
  }
  if (!membership.coveredVehicleTypes.includes(vehicleType)) return "vehicle";
  if (!membership.coveredModes.includes(mode)) return "mode";
  return null;
}
