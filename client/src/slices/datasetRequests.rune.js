import { answered, write } from "../api.rune";
import {
  changeDataset, datasetUrl, ofThisTeam, outcome, send, startLoading, tracked,
} from "./dataset.rune";

const listUrl = (input) => `${datasetUrl(input)}/dataRequests`;
export const requestUrl = (input) => `${listUrl(input)}/${input.dataRequest_id}`;

// `edit` gives a new data request
const changeRequest = ({ dataset_id, dataRequest_id }, edit) => changeDataset(dataset_id, (dataset) => ({
  ...dataset,
  DataRequests: dataset.DataRequests.map((item) => (item.id === dataRequest_id ? edit(item) : item)),
}));
export const replaceRequest = (next, input) => changeRequest(input, () => next);

export const getDataRequestsByDataset = tracked((input) => answered(listUrl(input)), (requests, { dataset_id }) => {
  changeDataset(dataset_id, (dataset) => ({ ...dataset, DataRequests: requests }));
});

export const createDataRequest = tracked(
  (input) => answered(listUrl(input), { method: "POST", body: input.data }),
  (created, { dataset_id }) => {
    changeDataset(dataset_id, (dataset) => ({ ...dataset, DataRequests: [...dataset.DataRequests, created] }));
  },
);

export const updateDataRequest = tracked(
  (input) => send(requestUrl(input), { method: "PUT", body: input.data }, "Could not save the request configuration."),
  replaceRequest,
);

export const deleteDataRequest = tracked(
  (input) => answered(requestUrl(input), { method: "DELETE" }),
  (_, { dataset_id, dataRequest_id }) => {
    changeDataset(dataset_id, (dataset) => ({
      ...dataset,
      DataRequests: dataset.DataRequests.filter((item) => item.id !== dataRequest_id),
    }));
  },
);

export const runDataRequest = tracked(async (input) => {
  const { data, status } = await outcome(
    `${requestUrl(input)}/request`,
    input.getCache ? { getCache: input.getCache } : {},
  );
  return { response: data, status };
}, ({ response }, { dataset_id, dataRequest_id }) => {
  const failed = response?.status?.statusCode >= 300;
  changeRequest({
    dataset_id: parseInt(dataset_id, 10),
    dataRequest_id: parseInt(dataRequest_id, 10),
  }, (item) => ({
    ...item,
    loading: false,
    response: failed ? response : response?.dataRequest?.responseData?.data,
    error: failed,
    ...response?.dataRequest?.dataRequest,
  }));
}, (input) => {
  if (!ofThisTeam(input)) return;
  startLoading();
  changeRequest(input, (item) => ({ ...item, loading: true, error: false }));
});

export const getDataRequestBuilderMetadata = write((input) => send(
  `${requestUrl(input)}/builder-metadata${input.property_id ? `?property_id=${encodeURIComponent(input.property_id)}` : ""}`,
  {},
  "Failed to fetch builder metadata",
));
