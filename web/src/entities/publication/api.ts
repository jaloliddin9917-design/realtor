/**
 * A property's public version on the site (`/api/v1/properties/{id}/publication`): the saved
 * publication or a draft prefilled from the property, and the save / publish / unpublish calls.
 */
import { api, unwrap, type Schemas } from "@/shared/api";

export type Publication = Schemas["PublicationOut"];
export type PublicationInput = Schemas["PublicationIn"];

const path = (propertyId: string) => ({ params: { path: { property_id: propertyId } } });

export function fetchPublication(propertyId: string): Promise<Publication> {
  return unwrap(api.GET("/api/v1/properties/{property_id}/publication", path(propertyId)));
}

export function savePublication(propertyId: string, body: PublicationInput): Promise<Publication> {
  return unwrap(api.PUT("/api/v1/properties/{property_id}/publication", { ...path(propertyId), body }));
}

export function publishPublication(propertyId: string, body: PublicationInput): Promise<Publication> {
  return unwrap(api.POST("/api/v1/properties/{property_id}/publication/publish", { ...path(propertyId), body }));
}

export function unpublishPublication(propertyId: string): Promise<Publication> {
  return unwrap(api.POST("/api/v1/properties/{property_id}/publication/unpublish", path(propertyId)));
}

export type Realtor = Schemas["RealtorOut"];

/** Active users, for the "who do visitors call" choice (names only, open to every realtor). */
export function fetchRealtors(): Promise<Realtor[]> {
  return unwrap(api.GET("/api/v1/site/realtors"));
}

// ---- listings added by hand (found on other sites), and everything on the site ----

export type ManualPublication = Schemas["ManualPublicationOut"];
export type ManualPublicationInput = Schemas["ManualPublicationIn"];
export type SitePublication = Schemas["SitePublicationRow"];
export type PublicationStatus = Publication["status"];

const manualPath = (id: string) => ({ params: { path: { publication_id: id } } });

/** Every listing on (or meant for) the site, newest change first. */
export function fetchSitePublications(status?: PublicationStatus): Promise<SitePublication[]> {
  return unwrap(api.GET("/api/v1/site/publications", { params: { query: status ? { status } : {} } }));
}

/** An empty draft of a listing found on another site. */
export function createManual(): Promise<ManualPublication> {
  return unwrap(api.POST("/api/v1/site/manual"));
}

export function fetchManual(id: string): Promise<ManualPublication> {
  return unwrap(api.GET("/api/v1/site/manual/{publication_id}", manualPath(id)));
}

export function saveManual(id: string, body: ManualPublicationInput): Promise<ManualPublication> {
  return unwrap(api.PUT("/api/v1/site/manual/{publication_id}", { ...manualPath(id), body }));
}

export function publishManual(id: string, body: ManualPublicationInput): Promise<ManualPublication> {
  return unwrap(api.POST("/api/v1/site/manual/{publication_id}/publish", { ...manualPath(id), body }));
}

export function unpublishManual(id: string): Promise<ManualPublication> {
  return unwrap(api.POST("/api/v1/site/manual/{publication_id}/unpublish", manualPath(id)));
}

export async function deleteManual(id: string): Promise<void> {
  await unwrap(api.DELETE("/api/v1/site/manual/{publication_id}", manualPath(id)));
}

/** One photo per request: the server takes at most 30 MB at once, and a phone photo is 3–8 MB. */
export function uploadManualPhoto(id: string, file: File): Promise<ManualPublication> {
  const form = new FormData();
  form.append("photos", file);
  return unwrap(api.POST("/api/v1/site/manual/{publication_id}/photos", { ...manualPath(id), body: form as never, bodySerializer: (body: unknown) => body as FormData }));
}

export function removeManualPhoto(id: string, url: string): Promise<ManualPublication> {
  return unwrap(api.DELETE("/api/v1/site/manual/{publication_id}/photos", { params: { path: { publication_id: id }, query: { url } } }));
}
