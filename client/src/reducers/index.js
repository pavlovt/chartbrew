// individual reducers imports
import chart from "../slices/chart";
import error from "./error";
import dataset from "../slices/dataset";
import dataRequest from "./dataRequest";
import tutorial from "./tutorial";

const AppReducer = {
  chart,
  dataset,
  dataRequest,
  error,
  tutorial,
};

export default AppReducer;
