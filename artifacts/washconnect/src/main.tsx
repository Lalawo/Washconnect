import { createRoot } from "react-dom/client";
import { setRequestHeadersGetter } from "@workspace/api-client-react";
import App from "./App";
import "./index.css";

if (import.meta.env.DEV) {
  setRequestHeadersGetter(() => {
    const portal = window.sessionStorage.getItem("washconnect-dev-portal");
    return portal === "super_admin" || portal === "partner" || portal === "staff"
      ? { "x-washconnect-dev-portal": portal }
      : undefined;
  });
}

createRoot(document.getElementById("root")!).render(<App />);
