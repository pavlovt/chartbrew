import { changeChart, saveChart, selectCharts, tracked } from "./chart.rune";

const change = (edit) => (answer, { chart_id, cdc_id }) => changeChart(chart_id, (chart) => ({
  ...chart, ChartDatasetConfigs: edit(chart.ChartDatasetConfigs, answer, cdc_id),
}));

export const createCdc = tracked(({ data, ...input }, id) => (
  saveChart(input, id, "/chart-dataset-config", "POST", data)
), { fulfilled: change((cdcs, cdc) => [...cdcs, cdc]) });

export const updateCdc = tracked(({ cdc_id, data, ...input }, id) => (
  saveChart(input, id, `/chart-dataset-config/${cdc_id}`, "PUT", data)
), { fulfilled: change((cdcs, next) => cdcs.map((cdc) => (cdc.id === next.id ? { ...cdc, ...next } : cdc))) });

export const removeCdc = tracked(({ cdc_id, ...input }, id) => (
  saveChart(input, id, `/chart-dataset-config/${cdc_id}`, "DELETE")
), { fulfilled: change((cdcs, _, cdcId) => cdcs.filter((cdc) => cdc.id !== cdcId)) });

export const selectCdc = (chartId, cdcId) => {
  const chart = selectCharts().find((item) => item.id === chartId);
  return chart ? chart.ChartDatasetConfigs.find((cdc) => cdc.id === cdcId) : {};
};
