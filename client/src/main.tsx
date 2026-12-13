import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { HumographPage } from "./pages/HumographPage";
import "./index.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <HumographPage />
  </StrictMode>,
);
