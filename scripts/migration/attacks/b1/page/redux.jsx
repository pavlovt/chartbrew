// The same page over the Redux slices of `master`.
import React from "react";
import { configureStore } from "@reduxjs/toolkit";
import { Provider, useDispatch, useSelector } from "react-redux";
import datasets, { getDatasets, selectDatasets, updateDataset } from "@app/slices/dataset";
import team, { getTeamMembers, saveActiveTeam, selectTeamMembers } from "@app/slices/team";
import { busy, count } from "./work";

const store = configureStore({
  reducer: { dataset: datasets, team },
  middleware: (all) => all({ serializableCheck: false, immutableCheck: false }),
});
export const Root = ({ children }) => <Provider store={store}>{children}</Provider>;
export const load = () => {
  store.dispatch(saveActiveTeam({ id: 1 }));
  return store.dispatch(getDatasets({ team_id: 1 }));
};
// What the reducer does with the answer of a PUT: the change of one dataset
export const change = (id, legend) => store.dispatch({
  type: updateDataset.fulfilled.type, payload: { id, legend, DataRequests: [] }, meta: { arg: { team_id: 1 } },
});

export function Rows({ Row }) {
  count("list");
  return <ul>{useSelector(selectDatasets).map((dataset) => <Row key={dataset.id} dataset={dataset} />)}</ul>;
}
export function First({ slow = 0, wait, after }) {
  const legend = useSelector((state) => selectDatasets(state)[0]?.legend);
  busy(slow);
  if (wait) React.use(wait);
  return <b className="first" data-after={after}>{legend}</b>;
}
export function Deferred() {
  const now = useSelector(selectDatasets);
  const later = React.useDeferredValue(now);
  return <i id="deferred">{`${now[0]?.legend}/${later[0]?.legend}`}</i>;
}
export function Members() {
  const dispatch = useDispatch();
  React.useEffect(() => { dispatch(getTeamMembers({ team_id: 1 })); }, [dispatch]);
  return <i id="members">{useSelector(selectTeamMembers).length}</i>;
}
