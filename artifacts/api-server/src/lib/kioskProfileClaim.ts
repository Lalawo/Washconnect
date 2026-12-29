/** Linking an app account to the profile a customer left at a station kiosk (phone, no email). */

/** 0901234567 for any way of writing a Vietnamese number (+84 90 123 45 67, 84901234567). */
export function localPhone(value: string): string {
  const digits = value.replace(/\D/g, "").replace(/^(?:0084|84)(?=\d{9}$)/, "0");
  return /^0\d{9}$/.test(digits) ? digits : value.trim();
}

type Profile = {
  phone: string;
  email: string | null;
  clerkUserId: string | null;
  mergedIntoCustomerId: number | null;
  role: string;
};

/**
 * "link": the signed-in person verified this phone, hand the profile over.
 * "verify": the profile exists but a typed number alone must not open another person's profile.
 * "none": nothing to claim (no profile, or it already belongs to an account).
 */
export function kioskProfileClaim(profile: Profile | undefined, verifiedPhones: string[]): "link" | "verify" | "none" {
  if (!profile || profile.clerkUserId || profile.email || profile.mergedIntoCustomerId || profile.role !== "customer") return "none";
  return verifiedPhones.map(localPhone).includes(localPhone(profile.phone)) ? "link" : "verify";
}
