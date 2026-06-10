/**
 * View entry point. Mounts the approval card into the iframe document.
 *
 * Note: we deliberately do NOT wrap in <React.StrictMode>. Strict mode double-
 * invokes effects in development, which would call `app.connect()` twice.
 */
import { createRoot } from "react-dom/client";

import { ApprovalCard } from "./ApprovalCard";
import "./styles.css";

const container = document.getElementById("root");
if (!container) {
  throw new Error("Root element #root not found in mcp-app.html");
}

createRoot(container).render(<ApprovalCard />);
