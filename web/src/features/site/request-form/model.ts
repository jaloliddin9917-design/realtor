import { createEffect } from "effector";
import { sendSiteRequest } from "@/entities/site";

/** POST /public/requests — the form awaits it, so its own state shows sending / sent / error. */
export const sendRequestFx = createEffect(sendSiteRequest);
