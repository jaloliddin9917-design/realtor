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
