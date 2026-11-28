export type FranchiseFeePeriod = "monthly" | "quarterly" | "annual";
export type FranchiseFeeKind = "royalty" | "annual_site_fee";

export function dateIsValid(value: string) {
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value;
}

export function periodMatchesCadence(start: string, end: string, cadence: FranchiseFeePeriod) {
  if (!dateIsValid(start) || !dateIsValid(end) || end < start) return false;
  const from = new Date(`${start}T00:00:00.000Z`);
  const to = new Date(`${end}T00:00:00.000Z`);
  if (cadence === "annual") return from.getUTCMonth() === 0 && from.getUTCDate() === 1 &&
    to.getUTCFullYear() === from.getUTCFullYear() && to.getUTCMonth() === 11 && to.getUTCDate() === 31;
  if (cadence === "monthly") {
    const monthEnd = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + 1, 0));
    return from.getUTCDate() === 1 && to.getUTCFullYear() === from.getUTCFullYear() &&
      to.getUTCMonth() === from.getUTCMonth() && to.getUTCDate() === monthEnd.getUTCDate();
  }
  const quarterStartMonth = Math.floor(from.getUTCMonth() / 3) * 3;
  const quarterEnd = new Date(Date.UTC(from.getUTCFullYear(), quarterStartMonth + 3, 0));
  return from.getUTCMonth() === quarterStartMonth && from.getUTCDate() === 1 &&
    to.getUTCFullYear() === from.getUTCFullYear() && to.getUTCMonth() === quarterEnd.getUTCMonth() &&
    to.getUTCDate() === quarterEnd.getUTCDate();
}

export function calculateFranchiseFeeAmounts(input: {
  feeType: FranchiseFeeKind;
  serviceValueBase: number;
  royaltyRatePercent: number;
  annualFeePerSite: number;
  siteCount: number;
}) {
  const royaltyAmount = input.feeType === "royalty"
    ? Math.round((input.serviceValueBase * input.royaltyRatePercent / 100 + Number.EPSILON) * 100) / 100
    : 0;
  const fixedFeeAmount = input.feeType === "annual_site_fee"
    ? Math.round((input.annualFeePerSite * input.siteCount + Number.EPSILON) * 100) / 100
    : 0;
  return {
    serviceValueBase: input.feeType === "royalty" ? input.serviceValueBase : 0,
    royaltyRatePercent: input.feeType === "royalty" ? input.royaltyRatePercent : 0,
    royaltyAmount,
    annualFeePerSite: input.feeType === "annual_site_fee" ? input.annualFeePerSite : 0,
    siteCount: input.feeType === "annual_site_fee" ? input.siteCount : 0,
    fixedFeeAmount,
    totalAmount: royaltyAmount + fixedFeeAmount,
  };
}
