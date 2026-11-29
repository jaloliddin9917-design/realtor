import { RouterProvider, Route } from "atomic-router-react";
import { Provider } from "effector-react";
import { fork } from "effector";
import { Toaster } from "@/shared/ui/sonner";
import { router, routes } from "@/shared/router";
import { authorized } from "./router";
import { LoginPage } from "@/pages/login";
import { DashboardPage } from "@/pages/dashboard";
import { PropertiesPage } from "@/pages/properties";
import { PropertyPage } from "@/pages/property";
import { QueuePage } from "@/pages/queue";
import { CallPage } from "@/pages/call";
import { SettingsPage } from "@/pages/settings";
import { AdminSourcesPage } from "@/pages/admin-sources";
import { SiteHomePage } from "@/pages/site-home";
import { SiteListingPage } from "@/pages/site-listing";
import { PublishPage } from "@/pages/publish";
import { RequestsPage } from "@/pages/requests";
import { SiteListingsPage } from "@/pages/site-listings";
import { ManualListingPage } from "@/pages/manual-listing";

export const scope = fork();

export function App() {
  return (
    <Provider value={scope}>
      <RouterProvider router={router}>
        <Route route={routes.home} view={SiteHomePage} />
        <Route route={routes.siteListing} view={SiteListingPage} />
        <Route route={routes.login} view={LoginPage} />
        <Route route={authorized.dashboard} view={DashboardPage} />
        <Route route={authorized.properties} view={PropertiesPage} />
        <Route route={authorized.property} view={PropertyPage} />
        <Route route={authorized.publish} view={PublishPage} />
        <Route route={authorized.queue} view={QueuePage} />
        <Route route={authorized.requests} view={RequestsPage} />
        <Route route={authorized.siteListings} view={SiteListingsPage} />
        <Route route={authorized.manualListing} view={ManualListingPage} />
        <Route route={authorized.call} view={CallPage} />
        <Route route={authorized.settings} view={SettingsPage} />
        <Route route={authorized.adminSources} view={AdminSourcesPage} />
        <Toaster position="top-right" />
      </RouterProvider>
    </Provider>
  );
}
