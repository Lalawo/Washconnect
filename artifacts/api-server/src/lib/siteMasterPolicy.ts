export function isCoordinatePairComplete(
  latitude: number | null | undefined,
  longitude: number | null | undefined,
) {
  return (latitude == null) === (longitude == null);
}

export function isValidContactEmail(value: string) {
  return !value.trim() || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}
