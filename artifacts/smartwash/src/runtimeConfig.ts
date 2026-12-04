// Settings read from the server when the page loads, so the same build works
// with whatever Clerk application is configured on the host
// (CLERK_PUBLISHABLE_KEY / CLERK_PROXY_URL). Build-time VITE_* values are only
// a fallback for local development.
export type RuntimeConfig = {
  clerkPublishableKey?: string;
  clerkProxyUrl?: string;
};

declare global {
  interface Window {
    __APP_RUNTIME_CONFIG__?: RuntimeConfig;
  }
}

export async function loadRuntimeConfig(): Promise<void> {
  try {
    const response = await fetch("/api/public-config", {
      credentials: "same-origin",
      cache: "no-store",
      headers: { accept: "application/json" },
    });
    if (response.ok) {
      window.__APP_RUNTIME_CONFIG__ = (await response.json()) as RuntimeConfig;
    }
  } catch {
    // Fall back to build-time values.
  }
}

export function getRuntimeConfig(): RuntimeConfig {
  return window.__APP_RUNTIME_CONFIG__ ?? {};
}
