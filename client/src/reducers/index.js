// individual reducers imports
import error from "./error";
import dataRequest from "./dataRequest";
import tutorial from "./tutorial";

const AppReducer = {
  dataRequest,
  error,
  tutorial,
};

export default AppReducer;
