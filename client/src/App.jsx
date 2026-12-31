import React from "react";
import {
  createBrowserRouter, RouterProvider,
} from "react-router";
import { HelmetProvider } from "react-helmet-async";

import Main from "./containers/Main";
import { ThemeProvider } from "./modules/ThemeContext";

const router = createBrowserRouter([
  {
    element: <Main />,
    path: "*",
  },
]);

export default function App() {
  return (
    <HelmetProvider>
      <ThemeProvider>
        <RouterProvider router={router} />
      </ThemeProvider>
    </HelmetProvider>
  );
}
