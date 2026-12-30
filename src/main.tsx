import { ConvexProvider, ConvexReactClient } from "convex/react";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { ErrorBoundary } from "./ErrorBoundary";
import { logAndReport, reportUncaught } from "./lib/reports";
import "./styles/index.css";

const convexUrl: unknown = import.meta.env.VITE_CONVEX_URL;
const root = document.getElementById("root");
if (typeof convexUrl !== "string" || !convexUrl) throw new Error("VITE_CONVEX_URL is not set");
if (import.meta.env.DEV && !import.meta.env.VITE_CONVEX_SITE_URL) throw new Error("VITE_CONVEX_SITE_URL is not set");
if (!root) throw new Error("The page has no #root element");

reportUncaught();
createRoot(root, { onCaughtError: logAndReport, onUncaughtError: logAndReport }).render(
  <StrictMode>
    <ConvexProvider client={new ConvexReactClient(convexUrl)}>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </ConvexProvider>
  </StrictMode>,
);
