import React from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App.jsx";
import { SupportPortal } from "./features/support/SupportPortal.jsx";
import "./styles.css";

createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    {window.location.pathname.startsWith("/support") ? <SupportPortal /> : <App />}
  </React.StrictMode>,
);
