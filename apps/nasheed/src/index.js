import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import "./generated/tokens.css";
import "./styles.css";
import { startTheme } from "./theme";
import { register } from "./serviceWorkerRegistration";

startTheme();
createRoot(document.getElementById("root")).render(<React.StrictMode><App /></React.StrictMode>);
// The installed app opens without internet (owner, 2026-12-03); production builds only.
register();
