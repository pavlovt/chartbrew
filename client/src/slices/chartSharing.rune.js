import { checked, request, write } from "../api.rune";
import {
  changeChart, chartLoading, merge, send, tracked,
} from "./chart.rune";

const statusText = (response) => response.statusText;
const address = ({ project_id, chart_id }, path) => `/project/${project_id}/chart/${chart_id}/share/${path}`;
const share = (input, path, options) => checked(address(input, path), options, statusText);
const changePolicies = (edit) => (answer, input) => changeChart(input.chart_id, (chart) => ({
  ...chart, SharePolicies: edit(chart.SharePolicies || [], answer, input.policy_id),
}));

export const createShareString = tracked(
  ({ project_id, chart_id }) => send(`/project/${project_id}/chart/${chart_id}/share`, { method: "POST" }),
  { ...chartLoading, fulfilled: (chart) => merge(chart, { loading: false }) },
);

export const createSharePolicy = tracked(
  (input) => share(input, "policy", { method: "POST" }),
  { fulfilled: changePolicies((policies, policy) => [...policies, policy]) },
);

export const updateSharePolicy = tracked(
  ({ data, ...input }) => share(input, `policy/${input.policy_id}`, { method: "PUT", body: data }),
  { fulfilled: changePolicies((policies, next) => policies.map((policy) => (policy.id === next.id ? next : policy))) },
);

export const deleteSharePolicy = tracked(async (input) => {
  const response = await request(address(input, `policy/${input.policy_id}`), { method: "DELETE" });
  if (!response.ok) throw new Error(response.statusText);
}, { fulfilled: changePolicies((policies, _, id) => policies.filter((policy) => policy.id !== id)) });

export const generateShareToken = write(({ data, ...input }) => share(input, "token", { method: "POST", body: data }));

// What a visitor reads. The query of the page comes after the snapshot and the token, and does not replace them.
const visit = (path) => write((input) => {
  const { snapshot, token, queryParams, password } = input;
  const query = new URLSearchParams({
    ...queryParams, ...(snapshot && { snapshot: true }), ...(token && { token }),
  });
  return checked(`${path(input)}?${query}`, {
    headers: { authorization: null, ...(password && { pass: password }) },
  }, async (response) => {
    const { code, error, message } = await response.json();
    return code || error || message;
  });
});

export const getEmbeddedChart = visit(({ embed_id }) => `/chart/${embed_id}/embedded`);
export const getSharedChart = visit(({ share_string }) => `/chart/share/${share_string}`);
