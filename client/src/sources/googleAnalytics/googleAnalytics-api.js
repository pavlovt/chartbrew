
import { request } from "../../api.rune";

export function getAccountDetails(projectId, connectionId) {
  const url = `/project/${projectId}/connection/${connectionId}/test`;
  const method = "GET";

  return request(url, { method })
    .then((response) => {
      if (!response.ok) return Promise.reject(response.status);

      return response.json();
    })
    .then((data) => {
      return data;
    })
    .catch((err) => {
      return Promise.reject(err);
    });
}

export function getMetadata(teamId, connectionId, propertyId) {
  const url = `/team/${teamId}/connections/${connectionId}/google/ga/metadata?property_id=${encodeURIComponent(propertyId)}`;
  const method = "GET";

  return request(url, { method })
    .then((response) => {
      if (!response.ok) return Promise.reject(response.status);

      return response.json();
    })
    .then((data) => {
      return data;
    })
    .catch((err) => {
      return new Promise((resolve, reject) => reject(err));
    });
}
