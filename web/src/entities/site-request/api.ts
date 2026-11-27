/** Call-back requests from the public site, as the CRM inbox sees them (`/api/v1/site/requests`). */
import { api, unwrap, type Schemas } from "@/shared/api";

export type SiteRequest = Schemas["SiteRequestOut"];
export type RequestTab = "new" | "called" | "all";

const path = (id: string) => ({ params: { path: { request_id: id } } });

export function fetchRequests(status: RequestTab): Promise<SiteRequest[]> {
  return unwrap(api.GET("/api/v1/site/requests", { params: { query: { status } } }));
}

/** New requests this user can act on — theirs and the unassigned ones. */
export function fetchRequestCount(): Promise<number> {
  return unwrap(api.GET("/api/v1/site/requests/count")).then((c) => c.new);
}

export function takeRequest(id: string): Promise<SiteRequest> {
  return unwrap(api.POST("/api/v1/site/requests/{request_id}/take", path(id)));
}

export function markRequestCalled(id: string): Promise<SiteRequest> {
  return unwrap(api.POST("/api/v1/site/requests/{request_id}/called", path(id)));
}
