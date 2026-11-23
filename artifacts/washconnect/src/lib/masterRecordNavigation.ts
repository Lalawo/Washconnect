export type MasterRecordType = "customer" | "vehicle";

export function readPositiveQueryId(search: string, key: string): number | null {
  const value = new URLSearchParams(search).get(key);
  if (!value || !/^\d+$/.test(value)) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export function partnerStationReturnPath(partnerId: string, locationId: string): string {
  const query = new URLSearchParams({ locationId });
  return `/partners/${encodeURIComponent(partnerId)}?${query.toString()}`;
}

export function masterRecordHref(
  type: MasterRecordType,
  id: number,
  returnTo: string,
): string {
  const query = new URLSearchParams({
    [type === "customer" ? "customerId" : "vehicleId"]: String(id),
    returnTo,
  });
  return `/${type === "customer" ? "customers" : "vehicles"}/360?${query.toString()}`;
}

export function readPartnerStationReturnPath(search: string): string | null {
  const returnTo = new URLSearchParams(search).get("returnTo");
  if (!returnTo || !returnTo.startsWith("/partners/") || returnTo.startsWith("//")) {
    return null;
  }
  try {
    const url = new URL(returnTo, "https://washconnect.local");
    return url.origin === "https://washconnect.local" &&
      /^\/partners\/[^/]+$/.test(url.pathname)
      ? `${url.pathname}${url.search}`
      : null;
  } catch {
    return null;
  }
}
