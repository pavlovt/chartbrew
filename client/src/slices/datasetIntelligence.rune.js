import { write } from "../api.rune";
import { datasetUrl, send } from "./dataset.rune";

const url = (input) => `${datasetUrl(input)}/intelligence`;

export const getDatasetIntelligence = write((input) => send(url(input), {}, "Could not load dataset meaning"));

export const refreshDatasetIntelligence = write((input) => (
  send(`${url(input)}/refresh`, { method: "POST" }, "Could not refresh dataset meaning")
));

export const updateDatasetIntelligence = write((input) => (
  send(`${url(input)}/overrides`, { method: "PUT", body: input.overrides }, "Could not save dataset meaning")
));
