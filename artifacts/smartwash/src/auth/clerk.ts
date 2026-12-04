import { publishableKeyFromHost } from "@clerk/react/internal";
import { shadcn } from "@clerk/themes";
import { getRuntimeConfig } from "@/runtimeConfig";

export const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");
const runtimeConfig = getRuntimeConfig();
export const clerkPubKey = publishableKeyFromHost(
  window.location.hostname,
  runtimeConfig.clerkPublishableKey || import.meta.env.VITE_CLERK_PUBLISHABLE_KEY,
);
export const clerkProxyUrl: string | undefined =
  runtimeConfig.clerkProxyUrl || import.meta.env.VITE_CLERK_PROXY_URL || undefined;

if (!clerkPubKey) {
  throw new Error("Missing Clerk publishable key for SmartWash: set CLERK_PUBLISHABLE_KEY on the server.");
}

export function stripBase(path: string) {
  return basePath && path.startsWith(basePath)
    ? path.slice(basePath.length) || "/"
    : path;
}

export const clerkAppearance = {
  theme: shadcn,
  cssLayerName: "clerk",
  options: {
    logoPlacement: "inside" as const,
    logoLinkUrl: basePath || "/",
    logoImageUrl: `${window.location.origin}${basePath}/logo.svg`,
  },
  variables: {
    colorPrimary: "#37d6c2",
    colorForeground: "#edf7f5",
    colorMutedForeground: "#9cb4b0",
    colorDanger: "#ff9a88",
    colorBackground: "#111d21",
    colorInput: "#17292e",
    colorInputForeground: "#edf7f5",
    colorNeutral: "#edf7f5",
    fontFamily: "Inter, sans-serif",
    borderRadius: "0.75rem",
  },
  elements: {
    rootBox: "w-full flex justify-center",
    cardBox: "bg-[#111d21] rounded-2xl w-[440px] max-w-full overflow-hidden border border-[#2b4549] shadow-2xl",
    card: "!shadow-none !border-0 !bg-transparent !rounded-none",
    footer: "!shadow-none !border-0 !bg-transparent !rounded-none",
    headerTitle: "font-semibold text-[#edf7f5]",
    headerSubtitle: "text-[#9cb4b0]",
    socialButtonsBlockButtonText: "font-medium text-[#edf7f5]",
    formFieldLabel: "font-semibold text-[#d5e8e4]",
    footerActionLink: "font-semibold text-[#37d6c2]",
    footerActionText: "text-[#9cb4b0]",
    dividerText: "text-[#9cb4b0]",
    identityPreviewEditButton: "text-[#37d6c2]",
    formFieldSuccessText: "text-[#73e1b3]",
    alertText: "text-[#ffd2c9]",
    logoBox: "h-12",
    logoImage: "h-10 w-10 rounded-xl",
    socialButtonsBlockButton: "border border-[#2b4549] bg-[#17292e] hover:bg-[#1d3438]",
    formButtonPrimary: "bg-[#37d6c2] text-[#0c1820] hover:bg-[#57e4d1]",
    formFieldInput: "border border-[#2b4549] bg-[#17292e] text-[#edf7f5]",
    footerAction: "bg-transparent",
    dividerLine: "bg-[#2b4549]",
    alert: "border border-[#69473f] bg-[#321e1b]",
    otpCodeFieldInput: "border border-[#2b4549] bg-[#17292e] text-[#edf7f5]",
    formFieldRow: "text-[#d5e8e4]",
    main: "text-[#d5e8e4]",
  },
};
