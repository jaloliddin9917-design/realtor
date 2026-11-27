/**
 * The public site's data (`/api/v1/public/*`, no login): the agency's name and contacts, the
 * published listings and a listing page, and the call-back request form.
 */
import { api, unwrap, type Schemas } from "@/shared/api";

export type PublicSite = Schemas["PublicSite"];
export type PublicCard = Schemas["PublicCard"];
export type PublicListing = Schemas["PublicListing"];
export type PublicListingsPage = Schemas["PublicListingsPage"];
export type PublicRequestInput = Schemas["PublicRequestIn"];
export type PublicDeal = "rent" | "sale";
export type PublicType = "apartment" | "house" | "commercial";

/** The public list's filters, as the home page's address carries them. */
export interface PublicQuery {
  deal: PublicDeal;
  property_type?: PublicType;
  district?: string;
  price_min?: number;
  price_max?: number;
  page?: number;
}

const TYPES: readonly string[] = ["apartment", "house", "commercial"];
const positive = (v: string | undefined) => (v && /^\d+$/.test(v) && Number(v) > 0 ? Number(v) : undefined);

/** The home page's query string (`?deal=sale&type=house&district=…&price_min=…&page=2`) as
 * API filters: rent unless it says sale, unknown values dropped. */
export function toPublicQuery(query: Record<string, string>): PublicQuery {
  return {
    deal: query.deal === "sale" ? "sale" : "rent",
    property_type: TYPES.includes(query.type ?? "") ? (query.type as PublicType) : undefined,
    district: query.district || undefined,
    price_min: positive(query.price_min),
    price_max: positive(query.price_max),
    page: positive(query.page),
  };
}

export function fetchPublicSite(): Promise<PublicSite> {
  return unwrap(api.GET("/api/v1/public/site"));
}

export function fetchPublicListings(query: PublicQuery): Promise<PublicListingsPage> {
  return unwrap(api.GET("/api/v1/public/listings", { params: { query } }));
}

export function fetchPublicListing(slug: string): Promise<PublicListing> {
  return unwrap(api.GET("/api/v1/public/listings/{slug}", { params: { path: { slug } } }));
}

export function sendSiteRequest(body: PublicRequestInput): Promise<void> {
  return unwrap(api.POST("/api/v1/public/requests", { body })).then(() => undefined);
}
