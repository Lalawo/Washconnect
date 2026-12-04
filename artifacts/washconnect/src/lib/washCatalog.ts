// Shared, standard option lists for Wash Configuration and site setup so that
// forms offer a dropdown instead of free text. Codes are stored as-is in the
// API; labels are for display only.

export const BAY_TYPES = [
  { code: "MANUAL_BAY", label: "Khoang rửa tay", description: "Nhân viên rửa thủ công, không cần máy tự động." },
  { code: "AUTOMATIC_BAY", label: "Khoang rửa tự động", description: "Có máy rửa tự động; cần gắn thiết bị online." },
  { code: "SELF_SERVICE_BAY", label: "Khoang tự phục vụ", description: "Khách tự rửa bằng thiết bị tại khoang; cần gắn thiết bị online." },
  { code: "VACUUM_BAY", label: "Khu hút bụi", description: "Vị trí hút bụi nội thất." },
  { code: "DRYING_BAY", label: "Khu lau khô", description: "Lau khô, hoàn thiện sau rửa." },
  { code: "DETAILING_BAY", label: "Khu chăm sóc chi tiết", description: "Vệ sinh nội thất, đánh bóng, phủ ceramic…" },
  { code: "WAITING_BAY", label: "Khu chờ", description: "Xe chờ vào khoang hoặc chờ bàn giao." },
] as const;

export const ZONE_TYPES = [
  { code: "reception", label: "Tiếp nhận" },
  { code: "wash", label: "Rửa xe" },
  { code: "vacuum", label: "Hút bụi" },
  { code: "drying", label: "Lau khô" },
  { code: "detailing", label: "Chăm sóc chi tiết" },
  { code: "waiting", label: "Chờ / bàn giao" },
  { code: "other", label: "Khác" },
] as const;

export function bayTypeLabel(code: string | null | undefined) {
  if (!code) return "";
  return BAY_TYPES.find((type) => type.code === code)?.label ?? code;
}

export function zoneTypeLabel(code: string | null | undefined) {
  if (!code) return "";
  return ZONE_TYPES.find((type) => type.code === code)?.label ?? code;
}

/** Bays of these types must be linked to an online machine before launch. */
export const MACHINE_BAY_TYPES = new Set(["AUTOMATIC_BAY", "SELF_SERVICE_BAY"]);
