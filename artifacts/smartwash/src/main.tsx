import { createRoot } from "react-dom/client";
import { setRequestHeadersGetter } from "@workspace/api-client-react";
import App from "./App";
import "./index.css";

if (import.meta.env.DEV) {
  setRequestHeadersGetter(() => {
    const portal = window.sessionStorage.getItem("washconnect-dev-portal");
    return portal === "staff" ? { "x-washconnect-dev-portal": "staff" } : undefined;
  });
}

createRoot(document.getElementById("root")!).render(<App />);
