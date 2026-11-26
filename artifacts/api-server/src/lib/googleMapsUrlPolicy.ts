const GOOGLE_MAPS_HOSTS = new Set([
  "google.com",
  "www.google.com",
  "maps.google.com",
  "maps.app.goo.gl",
  "goo.gl",
]);

export function isGoogleMapsUrl(value: string) {
  try {
    const url = new URL(value.trim());
    if (
      url.protocol !== "https:" ||
      !GOOGLE_MAPS_HOSTS.has(url.hostname.toLowerCase()) ||
      url.username ||
      url.password ||
      url.port
    ) {
      return false;
    }
    if (["google.com", "www.google.com"].includes(url.hostname.toLowerCase())) {
      return url.pathname.startsWith("/maps");
    }
    if (url.hostname.toLowerCase() === "maps.google.com") {
      return url.pathname.length > 1 || url.search.length > 0;
    }
    return url.pathname.length > 1;
  } catch {
    return false;
  }
}
