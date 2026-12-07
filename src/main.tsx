import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import "@/lib/logger";
import "@fontsource/cormorant-garamond/500.css";
import "@fontsource/cormorant-garamond/500-italic.css";
import "./index.css";
import "./styles/modules.css";
import "./styles/solid.css";
import "./styles/scanner.css";
import "./styles/site.css";
import "./styles/pages.css";
import "./styles/portal.css";
import { TRPCProvider } from "@/providers/trpc";
import App from "./App";
import { reloadOnNewVersion } from "@/lib/sw-update";

reloadOnNewVersion();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <TRPCProvider>
        <App />
      </TRPCProvider>
    </BrowserRouter>
  </StrictMode>,
);
