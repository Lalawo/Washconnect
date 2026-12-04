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
  throw new Error("Missing Clerk publishable key for WashConnect: set CLERK_PUBLISHABLE_KEY on the server.");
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
    colorPrimary: "#176c70",
    colorForeground: "#1b3035",
    colorMutedForeground: "#61777b",
    colorDanger: "#a44e3d",
    colorBackground: "#fffefa",
    colorInput: "#f7faf9",
    colorInputForeground: "#253e40",
    colorNeutral: "#1b3035",
    fontFamily: "DM Sans, sans-serif",
    borderRadius: "0.75rem",
  },
  elements: {
    rootBox: "w-full flex justify-center",
    cardBox: "bg-[#fffefa] rounded-2xl w-[440px] max-w-full overflow-hidden border border-[#dce7e5] shadow-xl",
    card: "!shadow-none !border-0 !bg-transparent !rounded-none",
    footer: "!shadow-none !border-0 !bg-transparent !rounded-none",
    headerTitle: "font-semibold text-[#1b3035]",
    headerSubtitle: "text-[#61777b]",
    socialButtonsBlockButtonText: "font-medium text-[#31484b]",
    formFieldLabel: "font-semibold text-[#30484a]",
    footerActionLink: "font-semibold text-[#176c70]",
    footerActionText: "text-[#647a7b]",
    dividerText: "text-[#718481]",
    identityPreviewEditButton: "text-[#176c70]",
    formFieldSuccessText: "text-[#237152]",
    alertText: "text-[#934d40]",
    logoBox: "h-12",
    logoImage: "h-10 w-10 rounded-xl",
    socialButtonsBlockButton: "border border-[#dce7e5] bg-white hover:bg-[#f5faf7]",
    formButtonPrimary: "bg-[#176c70] text-white hover:bg-[#105b60]",
    formFieldInput: "border border-[#d5e1de] bg-white text-[#253e40]",
    footerAction: "bg-transparent",
    dividerLine: "bg-[#dce7e5]",
    alert: "border border-[#efd0c9] bg-[#fff4f0]",
    otpCodeFieldInput: "border border-[#d5e1de] bg-white text-[#253e40]",
    formFieldRow: "text-[#30484a]",
    main: "text-[#30484a]",
  },
};
