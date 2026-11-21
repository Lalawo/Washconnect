import { createRoot } from "react-dom/client";
import { setRequestHeadersGetter } from "@workspace/api-client-react";
import App from "./App";
import "./index.css";

if (import.meta.env.DEV) {
  setRequestHeadersGetter(() =>
    window.sessionStorage.getItem("smartwash-dev-portal") === "1"
      ? { "x-smartwash-dev-portal": "1" }
      : undefined,
  );
}

createRoot(document.getElementById("root")!).render(<App />);
