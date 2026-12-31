import React from "react";
import { Provider } from "react-redux";
import {
  createBrowserRouter, RouterProvider,
} from "react-router";
import { configureStore } from "@reduxjs/toolkit";
import { HelmetProvider } from "react-helmet-async";

import Main from "./containers/Main";
import reducer from "./reducers";
import { ThemeProvider } from "./modules/ThemeContext";
import { onActiveTeam } from "./slices/team.rune";
import { activeTeamChanged } from "./slices/dataset";

const store = configureStore({
  devTools: import.meta.env.DEV ? { maxAge: 30, trace: false } : false,
  reducer,
});

// `dataset`, still in Redux, hides what is not of the active team.
onActiveTeam((team) => store.dispatch(activeTeamChanged(team?.id)));

const router = createBrowserRouter([
  {
    element: <Main />,
    path: "*",
  },
]);

export default function App() {
  return (
    <Provider store={store}>
      <HelmetProvider>
        <ThemeProvider>
          <RouterProvider router={router} />
        </ThemeProvider>
      </HelmetProvider>
    </Provider>
  );
}
