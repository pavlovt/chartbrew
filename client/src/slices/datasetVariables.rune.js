import { changeDataset, datasetUrl, send, tracked } from "./dataset.rune";
import { replaceRequest, requestUrl } from "./datasetRequests.rune";

const created = (url, keep) => tracked((input) => send(
  `${url(input)}/variableBindings`, { method: "POST", body: input.data }, "Failed to create variable binding",
), keep);
const updated = (url, keep) => tracked((input) => send(
  `${url(input)}/variableBindings/${input.variable_id}`,
  { method: "PUT", body: input.data },
  "Failed to update variable binding",
), keep);
const deleted = (url, keep) => tracked((input) => send(
  `${url(input)}/variableBindings/${input.variable_id}`, { method: "DELETE" }, "Failed to delete variable binding",
), keep);

const changeBindings = (id, edit) => changeDataset(id, (dataset) => ({
  ...dataset, VariableBindings: edit(dataset.VariableBindings),
}));

export const createDatasetVariableBinding = created(datasetUrl, (binding, { dataset_id }) => {
  changeBindings(dataset_id, (bindings) => [...bindings, binding]);
});
export const updateDatasetVariableBinding = updated(datasetUrl, (binding, { dataset_id, variable_id }) => {
  changeBindings(dataset_id, (bindings) => bindings.map((item) => (item.id === variable_id ? binding : item)));
});
export const deleteDatasetVariableBinding = deleted(datasetUrl, (dataset, { dataset_id }) => {
  changeDataset(dataset_id, () => dataset);
});

// The answer to a change of a variable of a data request is the data request
export const createVariableBinding = created(requestUrl, replaceRequest);
export const updateVariableBinding = updated(requestUrl, replaceRequest);
export const deleteVariableBinding = deleted(requestUrl, replaceRequest);
