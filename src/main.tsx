import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { unlockSound } from "./notify";
import "./index.css";

// Sound may start only after the visitor's first click or key press.
for (const event of ["pointerdown", "keydown"] as const) {
  window.addEventListener(event, unlockSound, { once: true });
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
