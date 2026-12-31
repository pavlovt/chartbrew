// individual reducers imports
import user from "../slices/user";
import project from "../slices/project";
import team from "../slices/team";
import chart from "../slices/chart";
import connection from "../slices/connection";
import error from "./error";
import dataset from "../slices/dataset";
import dataRequest from "./dataRequest";
import tutorial from "./tutorial";
import integration from "../slices/integration";
import chartTemplate from "../slices/chartTemplate";

const AppReducer = {
  user,
  project,
  team,
  chart,
  connection,
  dataset,
  dataRequest,
  error,
  tutorial,
  integration,
  chartTemplate,
};

export default AppReducer;
