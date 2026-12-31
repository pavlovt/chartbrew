// individual reducers imports
import user from "../slices/user";
import project from "../slices/project";
import chart from "../slices/chart";
import error from "./error";
import dataset from "../slices/dataset";
import dataRequest from "./dataRequest";
import tutorial from "./tutorial";

const AppReducer = {
  user,
  project,
  chart,
  dataset,
  dataRequest,
  error,
  tutorial,
};

export default AppReducer;
