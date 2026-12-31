// individual reducers imports
import chart from "../slices/chart";
import error from "./error";
import dataRequest from "./dataRequest";
import tutorial from "./tutorial";

const AppReducer = {
  chart,
  dataRequest,
  error,
  tutorial,
};

export default AppReducer;
