// The rune files of the app, as its components read them.
import React from "react";
import { changeDataset, getDatasets, selectDatasets } from "@app/slices/dataset.rune";
import { getTeamMembers, saveActiveTeam, selectTeamMembers } from "@app/slices/team.rune";
import { busy, count } from "./work";

export const Root = ({ children }) => children;
export const load = () => {
  saveActiveTeam({ id: 1 });
  return getDatasets.run({ team_id: 1 });
};
export const change = (id, legend) => changeDataset(id, (dataset) => ({ ...dataset, legend }));
export const askMembers = () => getTeamMembers.run({ team_id: 1 });

export function Rows({ Row }) {
  count("list");
  return <ul>{selectDatasets().map((dataset) => <Row key={dataset.id} dataset={dataset} />)}</ul>;
}
export function First({ slow = 0, wait, after }) {
  const early = after ? null : selectDatasets()[0]?.legend;
  busy(slow);
  if (wait) React.use(wait);
  const late = after ? selectDatasets()[0]?.legend : early;
  return <b className="first">{late}</b>;
}
export function Deferred() {
  const now = selectDatasets();
  const later = React.useDeferredValue(now);
  return <i id="deferred">{`${now[0]?.legend}/${later[0]?.legend}`}</i>;
}
export function Members() {
  React.useEffect(() => { askMembers(); }, []);
  return <i id="members">{selectTeamMembers().length}</i>;
}
