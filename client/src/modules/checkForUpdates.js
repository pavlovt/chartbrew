import { request } from "../api.rune";

function checkForUpdates() {
  const url = `/update`;
  const method = "GET";
  const headers = { authorization: null };

  return request(url, { method, headers })
    .then((response) => {
      if (!response.ok) return Promise.reject(response.statusCode);

      return response.json();
    })
    .then((data) => {
      return data;
    })
    .catch((err) => {
      return Promise.reject(err);
    });
}

export default checkForUpdates;
