# Cloudflare Web Analytics and CSP

The rustkore.dev Web Analytics site is configured for automatic RUM injection,
excluding visitors in the EEA, UK and Switzerland. The setting is managed in
Cloudflare Dashboard → Web analytics → rustkore.dev → Manage site. It is not
configured by the application or Wrangler.

Cloudflare may inject a versioned URL under
`https://static.cloudflareinsights.com/beacon.min.js/`. The static-assets CSP
allows only the beacon path and its versioned children. Automatic injection
sends measurements to the same-origin `/cdn-cgi/rum` endpoint, already covered
by `connect-src 'self'`. No inline script or evaluation permission is needed.

If Web Analytics is disabled in the dashboard, remove the two beacon sources
from `public/_headers` in a subsequent change. Manual installation has a
different collection endpoint and is not enabled here.

References

- https://developers.cloudflare.com/web-analytics/faq/#what-do-i-need-to-add-to-my-content-security-policy-csp
- https://developers.cloudflare.com/web-analytics/get-started/
