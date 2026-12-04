import { createRoot } from "react-dom/client";
import { setRequestHeadersGetter } from "@workspace/api-client-react";
import { loadRuntimeConfig } from "./runtimeConfig";
import "./index.css";

if (import.meta.env.DEV) {
  setRequestHeadersGetter(() => {
    const portal = window.sessionStorage.getItem("washconnect-dev-portal");
    return portal === "super_admin" || portal === "partner" || portal === "staff"
      ? { "x-washconnect-dev-portal": portal }
      : undefined;
  });
}

// Load server-provided settings (Clerk key) before the app modules evaluate.
void loadRuntimeConfig()
  .then(() => import("./App"))
  .then(({ default: App }) => {
    createRoot(document.getElementById("root")!).render(<App />);
  });
