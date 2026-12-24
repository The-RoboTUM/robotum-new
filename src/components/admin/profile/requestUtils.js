import { PROFILE_REQUEST_STATUS } from "@data";

/** Newest request for a field (`requests` is sorted newest first), or null. */
export const latestRequest = (requests, field) =>
  requests.find((r) => r.field === field) ?? null;

export const isPending = (request) =>
  request?.status === PROFILE_REQUEST_STATUS.PENDING;

/** Newest request about one project, or null. */
export const latestProjectRequest = (requests, projectId) =>
  requests.find((r) => r.projectId === projectId) ?? null;
