// The old free-tier address (realtor.jaloliddin9917.workers.dev) only forwards to the real app
// on the Eskiz VPS. The path and query are kept, so a shared /elon/<slug> or /properties/<id>
// link still lands on the same page. 302 rather than 301: the VPS address may still move to a
// real domain, and browsers keep a 301 for good.
const TARGET = "https://realtor.95-130-227-21.sslip.io";

export default {
  fetch(request) {
    const url = new URL(request.url);
    return Response.redirect(TARGET + url.pathname + url.search, 302);
  },
};
