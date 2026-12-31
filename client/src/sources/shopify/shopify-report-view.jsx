import React from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router";
import { HelmetProvider } from "react-helmet-async";

import Report from "../../containers/PublicDashboard/Report";
import { ThemeProvider } from "../../modules/ThemeContext";
import "../../input.css";
import "../../index.css";

const projectId = Number(window.location.hash.slice(1));

createRoot(document.getElementById("root")).render(
  <HelmetProvider>
    <ThemeProvider>
      <MemoryRouter initialEntries={[`/report/${projectId}`]}>
        <Routes>
          <Route path="/report/:brewName" element={<Report shopify />} />
        </Routes>
      </MemoryRouter>
    </ThemeProvider>
  </HelmetProvider>
);
