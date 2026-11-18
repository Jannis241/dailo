import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { installCategoryColorVars } from "./lib/colors";
import { watchSystemTheme } from "./lib/store";
import "./styles.css";

installCategoryColorVars();
watchSystemTheme();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
