import { createEffect, createStore } from "effector";
import { isApiProblem } from "@/shared/api";
import { fetchPublicListing, fetchPublicListings, fetchPublicSite, type PublicListing, type PublicListingsPage, type PublicSite } from "./api";

export const fetchSiteFx = createEffect(fetchPublicSite);
export const fetchListingsFx = createEffect(fetchPublicListings);
export const fetchListingFx = createEffect(fetchPublicListing);

/** The agency's name and contacts; null until the first public page loads them. */
export const $site = createStore<PublicSite | null>(null).on(fetchSiteFx.doneData, (_, s) => s);
export const $listingsPage = createStore<PublicListingsPage | null>(null).on(fetchListingsFx.doneData, (_, p) => p);
export const $listingsPending = fetchListingsFx.pending;
/** The open listing page, cleared while the next one loads so a stale one never shows. */
export const $listing = createStore<PublicListing | null>(null).on(fetchListingFx.doneData, (_, l) => l).reset(fetchListingFx);
/** The open listing is gone (unpublished, taken, or a wrong link). */
export const $listingMissing = createStore(false)
  .on(fetchListingFx.failData, (_, e) => isApiProblem(e) && e.status === 404)
  .reset(fetchListingFx);
export const $listingPending = fetchListingFx.pending;
