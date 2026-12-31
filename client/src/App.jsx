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
import { clearVisitor } from "./api.rune";
import { clearUser, logout } from "./slices/user";
import { onActiveTeam } from "./slices/team.rune";
import { activeTeamChanged } from "./slices/dataset";

// What a rune file did in `extraReducers` for an action of a slice that is still in Redux.
const runes = () => (next) => (action) => {
  if (logout.match(action) || clearUser.match(action)) clearVisitor();
  return next(action);
};

const store = configureStore({
  devTools: import.meta.env.DEV ? { maxAge: 30, trace: false } : false,
  reducer,
  middleware: (getDefault) => getDefault().concat(runes),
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
