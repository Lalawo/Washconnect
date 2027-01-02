/** Pure helpers for plate reads coming from kiosk cameras. */

export const DEFAULT_ANPR_CONFIRM_BELOW = 90;
export const ANPR_LATEST_DEFAULT_SECONDS = 180;
export const ANPR_EXIT_LOOKBACK_MS = 6 * 60 * 60 * 1000;

/** Letters and digits only, upper case: the key used to match plates. */
export function plateKey(value: string): string {
  return value.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/gi, "D").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/**
 * Vietnamese display format. Cars: 51A-123.45 / 51A-1234 / 51LD-123.45.
 * Motorbikes: 59X1-123.45. Anything else is returned as the key.
 */
export function displayPlate(value: string): string {
  const key = plateKey(value);
  const match = /^(\d{2})([A-Z]{1,2})(\d{4,7})$/.exec(key);
  if (!match) return key;
  const [, province, series, digits] = match;
  let prefix = `${province}${series}`;
  let tail = digits;
  if (series.length === 1 && digits.length >= 6) {
    prefix += digits[0];
    tail = digits.slice(1);
  }
  if (tail.length === 5) return `${prefix}-${tail.slice(0, 3)}.${tail.slice(3)}`;
  if (tail.length === 4) return `${prefix}-${tail}`;
  return key;
}

/** "Nguyễn Văn An" -> "Nguyễn V. A." */
export function maskName(name: string | null | undefined): string {
  const words = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "Khách hàng";
  const [first, ...rest] = words;
  return [first, ...rest.map((word) => `${word[0]!.toUpperCase()}.`)].join(" ");
}

/** "0901234567" -> "090****567" */
export function maskPhone(phone: string | null | undefined): string | null {
  const digits = (phone ?? "").replace(/[^0-9+]/g, "");
  if (digits.length < 7) return null;
  return `${digits.slice(0, 3)}${"*".repeat(digits.length - 6)}${digits.slice(-3)}`;
}

export function confirmThreshold(configuration: unknown, platformDefault = DEFAULT_ANPR_CONFIRM_BELOW): number {
  const kiosk = (configuration as { kiosk?: { anprConfirmBelow?: unknown } } | null)?.kiosk;
  const value = Number(kiosk?.anprConfirmBelow);
  return Number.isFinite(value) && value >= 0 && value <= 100 ? value : platformDefault;
}
