import { $state } from "@re-runes/react";
import cookie from "react-cookies";
import moment from "moment";

import { checked, clearVisitor, onSignOut, request, write } from "../api.rune";
import { getAuthToken, tokenKey } from "../modules/auth";

const expires = moment().add(1, "month").toDate();

const initialState = { data: {}, auths: [] };
const ui = $state({ ...initialState });

onSignOut(() => {
  Object.assign(ui, initialState);
});

// The calls of someone who is not signed in send no token.
const anonymous = { authorization: null };
const fixed = (text) => () => text;

const keepSession = (userData) => {
  if (getAuthToken()) {
    cookie.remove(tokenKey, { path: "/" });
  }
  cookie.save(tokenKey, userData.token, { expires, path: "/" });
};

// The answer signs the user in.
const signIn = (url, options, refusal) => write(async (input) => {
  const userData = await checked(url, { method: "POST", ...options(input) }, refusal);
  keepSession(userData);
  ui.data = userData;
  return userData;
});

export const createUser = signIn("/user", (body) => ({ body, headers: anonymous }), fixed("Error creating user"));

export const createInvitedUser = signIn(
  "/user/invited", (body) => ({ body, headers: anonymous }), fixed("Error creating invited user"),
);

export const relog = signIn("/user/relog", () => ({}), fixed("Error relogging in"));

export const login = write(async (body) => {
  const userData = await checked("/user/login", { method: "POST", body, headers: anonymous }, async (response) => {
    try {
      return (await response.json()).error;
    } catch (e) {
      return response.statusText;
    }
  });
  keepSession(userData);
  // With a second factor to check, nobody is signed in yet.
  if (!userData?.method_id) ui.data = userData;
  return userData;
});

export const validate2faLogin = write(async ({ user_id, method_id, token, challenge }) => {
  const userData = await checked(`/user/${user_id}/2fa/${method_id}/login`, {
    method: "POST", body: { token, challenge }, headers: anonymous,
  }, async (response) => {
    const message = [401, 429].includes(response.status) ? await response.text() : "";
    return message || "Could not check the code. Try again.";
  });
  keepSession(userData);
  ui.data = userData;
  return userData;
});

export const updateUser = write(async ({ user_id, data }) => {
  const userData = await checked(`/user/${user_id}`, { method: "PUT", body: data }, fixed("Error updating user"));
  ui.data = userData;
  return userData;
});

export const deleteUser = write(async (user_id) => {
  const response = await request(`/user/${user_id}`, { method: "DELETE" });
  if (!response.ok) throw new Error("Error deleting user");
  cookie.remove(tokenKey, { path: "/" });
  const userData = await response.json();
  ui.data = {};
  return userData;
});

export const sendFeedback = write(({ name, feedback, email }) => checked("/user/feedback", {
  method: "POST", body: { "from": name, "email": email, "data": feedback }, headers: anonymous,
}, fixed("Error sending feedback")));

export const requestPasswordReset = write((email) => checked(
  "/user/password/reset", { method: "POST", body: { email }, headers: anonymous }, fixed("Error requesting password reset"),
));

export const changePasswordWithToken = write(({ hash, token, password }) => checked(
  "/user/password/change",
  { method: "PUT", body: { password, token, hash }, headers: anonymous },
  fixed("Error changing password"),
));

export const areThereAnyUsers = write(() => (
  checked("/app/users", { headers: anonymous }, fixed("Error checking if there are any users"))
));

export const requestEmailUpdate = write(({ user_id, email }) => checked(
  `/user/${user_id}/email/verify`, { method: "POST", body: { email } }, fixed("Error requesting email update"),
));

export const updateEmail = write(({ user_id, token }) => checked(
  `/user/${user_id}/email/update`, { method: "PUT", body: { token } }, fixed("Error updating email"),
));

export const completeTutorial = write(async ({ user_id, tutorial }) => {
  const tutorials = { ...(ui.data?.tutorials || {}), ...tutorial };
  await checked(`/user/${user_id}`, { method: "PUT", body: { tutorials } }, fixed("Error completing tutorial"));
  ui.data.tutorials = tutorials;
  return tutorials;
});

export const get2faAppCode = write((user_id) => (
  checked(`/user/${user_id}/2fa/app`, { method: "POST" }, fixed("Error getting 2fa code"))
));

export const verify2faApp = write(({ user_id, token, password }) => checked(
  `/user/${user_id}/2fa/app/verify`, { method: "POST", body: { token, password } }, fixed("Error verifying 2fa app"),
));

export const get2faMethods = write(async (user_id) => {
  const methods = await checked(`/user/${user_id}/2fa`, {}, fixed("Error getting 2fa methods"));
  ui.auths = methods;
  return methods;
});

export const remove2faMethod = write(async ({ user_id, method_id, password }) => {
  const answer = await checked(
    `/user/${user_id}/2fa/${method_id}`, { method: "DELETE", body: { password } }, fixed("Could not delete 2fa method"),
  );
  ui.auths = ui.auths.filter((method) => method.id !== method_id);
  return answer;
});

export const pinDashboard = write(async ({ user_id, project_id }) => {
  const pin = await checked(`/user/${user_id}/pin`, { method: "POST", body: { project_id } }, fixed("Error pinning dashboard"));
  ui.data.PinnedDashboards = [...ui.data.PinnedDashboards, pin];
  return pin;
});

export const unpinDashboard = write(async ({ user_id, pin_id }) => {
  const answer = await checked(`/user/${user_id}/pin/${pin_id}`, { method: "DELETE" }, fixed("Error unpinning dashboard"));
  ui.data.PinnedDashboards = ui.data.PinnedDashboards.filter((pin) => pin.id !== pin_id);
  return answer;
});

export function logout() {
  clearVisitor();
  cookie.remove(tokenKey, { path: "/" });
  window.location.href = "/";
}

export function clearUser() {
  clearVisitor();
}

export const selectUser = () => ui.data;
export const selectAuths = () => ui.auths;
export const selectUserLoading = () => [
  createUser, updateUser, deleteUser, createInvitedUser, login, relog,
  completeTutorial, get2faMethods, remove2faMethod, validate2faLogin, pinDashboard, unpinDashboard,
].some((operation) => operation.pending);
